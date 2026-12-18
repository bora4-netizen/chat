import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { api, getAssetUrl } from '../lib/api';
import { getSocket, connectSocket, onCallIncoming, offCallIncoming, onCallRinging, offCallRinging, onCallAccepted, offCallAccepted, onCallRejected, offCallRejected, onCallEnded, offCallEnded, onCallMissed, offCallMissed, onCallBusy, offCallBusy, onCallOffer, offCallOffer, onCallAnswer, offCallAnswer, onCallIceCandidate, offCallIceCandidate, emitCallOffer, emitCallAnswer, emitCallIceCandidate } from '../lib/socket';
import type { Conversation, FriendRequest, Message, User } from '../types';
import { onNetworkChange } from '../lib/pwa';
import { cacheConversations, getCachedConversations, cacheMessages, getCachedMessages, addToOutbox, getOutboxItems, upsertMessage, deleteMessageLocal, removeFromOutbox } from '../lib/offlineDb';
import { syncOutbox, onSyncChange, retryFailedOutboxItem } from '../lib/offlineSync';
import { LogoMark } from '../components/Logo';
import { Html5Qrcode } from 'html5-qrcode';
import { p2pManager } from '../lib/p2p/manager';
import { NearbyPanel } from '../components/NearbyPanel';
import type { P2PConnectionState } from '../lib/p2p/types';
import {
  Search, Send, Paperclip, Moon, Sun, LogOut, UserPlus, Users, Settings, Bell, X,
  Check, CheckCheck, Phone, Mail, AtSign, MoreVertical, Trash2, Edit3, Reply, Ban, BellOff, Image as ImageIcon, MessageSquarePlus, ArrowLeft, Info, Maximize2, Minimize2, Mic, MicOff, Video, VideoOff, Pause, Play,
  Wifi, WifiOff, Clock, AlertCircle, RefreshCw, MessageCircle, PhoneCall, UserCircle, Radio, Download
} from 'lucide-react';

type Tab = 'chats' | 'friends' | 'requests' | 'settings';
type AppPage = 'messages' | 'contacts' | 'calls' | 'groups' | 'settings' | 'profile' | 'notifications';

export function ChatPage({ page = 'messages' }: { page?: AppPage }) {
  const navigate = useNavigate();
  const { user, logout, refreshMe } = useAuth();
  const { theme, toggle } = useTheme();
  const [tab, setTab] = useState<Tab>('chats');

  useEffect(() => {
    if (page === 'messages' || page === 'groups') setTab('chats');
    else if (page === 'contacts') setTab('friends');
    else if (page === 'settings' || page === 'profile') setTab('settings');
    else if (page === 'calls' || page === 'notifications') setTab('chats');
  }, [page]);

  useEffect(() => {
    if (page === 'notifications') { loadNotifications(); }
    if (page === 'calls') { loadCallsHistory(); }
    if (page === 'contacts') { loadSuggestions(); loadFriends(); loadRequests(); }
  }, [page]);

  useEffect(() => {
    return () => { void stopQrScanner(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [pinnedMessages, setPinnedMessages] = useState<any[]>([]);
  const [reactionPickerFor, setReactionPickerFor] = useState<string | null>(null);
  const [text, setText] = useState('');
  const draftKey = (cid: string | null) => `bora_draft_${cid || 'none'}`;
  const [search, setSearch] = useState('');
  const [friends, setFriends] = useState<User[]>([]);
  const [incoming, setIncoming] = useState<FriendRequest[]>([]);
  const [outgoing, setOutgoing] = useState<FriendRequest[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [searchResults, setSearchResults] = useState<User[]>([]);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [typingMap, setTypingMap] = useState<Record<string, string[]>>({});
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [showRight, setShowRight] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1280 : false));
  const [mobileShowList, setMobileShowList] = useState(true);
  const [msgSearch, setMsgSearch] = useState('');
  const [msgSearchResults, setMsgSearchResults] = useState<Message[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>('default');
  const [isOnlineState, setIsOnlineState] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [showNearby, setShowNearby] = useState(false);
  const [p2pState, setP2pState] = useState<P2PConnectionState>('disconnected');
  const [p2pPeerCount, setP2pPeerCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [showGroup, setShowGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [callsHistory, setCallsHistory] = useState<any[]>([]);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [contactTab, setContactTab] = useState<'discover' | 'requests' | 'friends'>('discover');
  const [requestTab, setRequestTab] = useState<'received' | 'sent'>('received');
  const [profilePreview, setProfilePreview] = useState<any | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [qrScanning, setQrScanning] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [scannerCameras, setScannerCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [scannerCameraId, setScannerCameraId] = useState('');
  const qrScannerRef = useRef<Html5Qrcode | null>(null);
  const qrScannerStartingRef = useRef(false);
  const qrScanHandledRef = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<any>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const cancelVoiceRecordingRef = useRef(false);

  // Call state
  const [callState, setCallState] = useState<'idle' | 'incoming' | 'active'>('idle');
  const [callData, setCallData] = useState<any>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const [peerConnection, setPeerConnection] = useState<RTCPeerConnection | null>(null);
  const [callStartTime, setCallStartTime] = useState<number>(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const durationTimer = useRef<any>(null);
  const [incomingCallAudio, setIncomingCallAudio] = useState<HTMLAudioElement | null>(null);
  const [mediaViewer, setMediaViewer] = useState<{ url: string; type: string } | null>(null);

  const active = useMemo(() => conversations.find(c => c.id === activeId) || null, [conversations, activeId]);

  function otherMember(conv: Conversation | null) {
    if (!conv || conv.type !== 'direct') return null;
    return conv.members.find(m => m.id !== user?.id) || null;
  }
  const activeOther = otherMember(active);

  async function refreshPendingCount() {
    try {
      const items = await getOutboxItems();
      setPendingCount(items.filter(i => i.status === 'pending' || i.status === 'failed').length);
    } catch { /* ignore */ }
  }

  async function loadConversations() {
    try {
      const res = await api.get('/conversations');
      const list = res.data.conversations || [];
      setConversations(list);
      cacheConversations(list).catch(() => {});
    } catch (err) {
      // Offline fallback
      const cached = await getCachedConversations().catch(() => []);
      if (cached.length > 0) setConversations(cached as any);
    }
  }
  async function loadFriends() {
    try { const res = await api.get('/friends'); setFriends(res.data.friends); } catch { /* offline */ }
  }
  async function loadRequests() {
    try { const res = await api.get('/friends/requests'); setIncoming(res.data.incoming); setOutgoing(res.data.outgoing); } catch { /* offline */ }
  }
  async function loadOnline() {
    const res = await api.get('/presence/online');
    setOnlineIds(new Set(res.data.userIds || []));
  }

  async function loadBlocked() {
    try {
      const res = await api.get('/blocks');
      setBlockedUsers(res.data.blocked || []);
    } catch { /* ignore */ }
  }

  async function loadNotifications() {
    try {
      const res = await api.get('/notifications');
      setNotifications(res.data.notifications || []);
    } catch { /* ignore */ }
  }

  async function markNotificationsRead() {
    try {
      await api.post('/notifications/read-all');
      setNotifications(prev => prev.map((n: any) => ({ ...n, is_read: 1 })));
    } catch { /* ignore */ }
  }

  async function loadCallsHistory() {
    try {
      const res = await api.get('/calls');
      setCallsHistory(res.data.calls || []);
    } catch { /* ignore */ }
  }

  async function loadSuggestions() {
    try {
      const res = await api.get('/friends/suggestions');
      setSuggestions(res.data.users || []);
    } catch { /* ignore */ }
  }

  async function openProfilePreviewById(userId: string) {
    try {
      const res = await api.get(`/users/${userId}/profile`);
      setProfilePreview(res.data);
    } catch (err: any) {
      setNotice(err?.response?.data?.message || 'Could not load profile.');
    }
  }

  async function openProfilePreviewByUsername(username: string) {
    try {
      const res = await api.get(`/users/lookup/${encodeURIComponent(username)}`);
      setProfilePreview(res.data);
      return true;
    } catch (err: any) {
      setNotice(err?.response?.data?.message || 'User not found.');
      return false;
    }
  }

  async function handleQrLookup(raw: string) {
    const value = raw.trim();
    if (!value) return;
    // Accept formats: username, @username, URL ending with /u/:username, or chattera:user:<username>
    let username = value;
    const m1 = value.match(/chattera:user:([a-zA-Z0-9_.]+)/i);
    const m2 = value.match(/\/u\/([a-zA-Z0-9_.]+)/i);
    if (m1) username = m1[1];
    else if (m2) username = m2[1];
    else if (value.startsWith('@')) username = value.slice(1);
    await openProfilePreviewByUsername(username);
  }

  function parseChatteraQr(raw: string): string | null {
    const value = raw.trim();
    if (!value) return null;
    const m1 = value.match(/chattera:user:([a-zA-Z0-9_.]{3,50})/i);
    if (m1) return m1[1].toLowerCase();
    const m2 = value.match(/\/u\/([a-zA-Z0-9_.]{3,50})/i);
    if (m2) return m2[1].toLowerCase();
    if (value.startsWith('@')) {
      const u = value.slice(1).trim();
      return /^[a-zA-Z0-9_.]{3,50}$/.test(u) ? u.toLowerCase() : null;
    }
    // Plain username (manual/QR) - only accept safe username shape
    if (/^[a-zA-Z0-9_.]{3,50}$/.test(value)) return value.toLowerCase();
    return null;
  }

  async function stopQrScanner() {
    qrScannerStartingRef.current = false;
    const scanner = qrScannerRef.current;
    qrScannerRef.current = null;
    if (scanner) {
      try {
        const state = (scanner as any).getState?.();
        // stop only if scanning/paused (2/3 in html5-qrcode), but safe to try
        await scanner.stop();
      } catch { /* ignore */ }
      try { await scanner.clear(); } catch { /* ignore */ }
    }
    setQrScanning(false);
  }

  async function startQrScanner(cameraId?: string) {
    if (qrScannerStartingRef.current) return;
    setScannerError('');
    qrScanHandledRef.current = false;

    if (!window.isSecureContext) {
      setScannerError('Camera access requires HTTPS (or localhost). Use manual username/QR code entry below.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError('Camera is not available in this browser. Use manual username/QR code entry below.');
      return;
    }

    // stop any existing scanner before starting a new one
    await stopQrScanner();
    qrScannerStartingRef.current = true;
    setQrScanning(true);

    try {
      const elementId = 'chattera-qr-reader';
      const el = document.getElementById(elementId);
      if (!el) throw new Error('Scanner view not ready.');
      el.innerHTML = '';

      const scanner = new Html5Qrcode(elementId, { verbose: false });
      qrScannerRef.current = scanner;

      const cameras = await Html5Qrcode.getCameras().catch(() => []);
      const mapped = (cameras || []).map((c: any) => ({ id: c.id, label: c.label || `Camera ${c.id.slice(0, 6)}` }));
      setScannerCameras(mapped);

      let chosenId = cameraId || scannerCameraId;
      if (!chosenId) {
        const back = mapped.find(c => /back|rear|environment/i.test(c.label));
        chosenId = back?.id || mapped[0]?.id || '';
      }
      setScannerCameraId(chosenId);

      const cameraConfig = chosenId ? { deviceId: { exact: chosenId } } : { facingMode: 'environment' as const };

      await scanner.start(
        cameraConfig,
        { fps: 10, qrbox: (vw: number, vh: number) => {
            const size = Math.min(vw, vh, 320) * 0.72;
            return { width: Math.max(180, Math.floor(size)), height: Math.max(180, Math.floor(size)) };
          },
          aspectRatio: 1.0,
        },
        async (decodedText: string) => {
          if (qrScanHandledRef.current) return;
          const username = parseChatteraQr(decodedText);
          if (!username) {
            setScannerError('That QR code is not a valid Chattera profile code. Try another code or use manual search.');
            return;
          }
          qrScanHandledRef.current = true;
          setQrInput(decodedText);
          setScannerError('');
          await stopQrScanner();
          setScannerOpen(false);
          await openProfilePreviewByUsername(username);
        },
        () => { /* ignore scan misses */ }
      );
    } catch (err: any) {
      const name = err?.name || '';
      const msg = String(err?.message || err || '');
      if (name === 'NotAllowedError' || /permission/i.test(msg)) {
        setScannerError('Camera permission was denied. Allow camera access in your browser settings, or use manual search.');
      } else if (name === 'NotFoundError' || /no camera/i.test(msg)) {
        setScannerError('No camera was found on this device. Use manual username/QR code entry.');
      } else if (/secure|https/i.test(msg)) {
        setScannerError('Camera access requires HTTPS (or localhost). Use manual username/QR code entry below.');
      } else {
        setScannerError('Could not start the camera scanner. You can still paste the QR code or enter a username.');
      }
      try { await stopQrScanner(); } catch {}
    } finally {
      qrScannerStartingRef.current = false;
      setQrScanning(false);
    }
  }

  async function openQrScanner() {
    setScannerOpen(true);
    setScannerError('');
    // start after modal renders
    setTimeout(() => { void startQrScanner(); }, 120);
  }

  async function closeQrScanner() {
    await stopQrScanner();
    setScannerOpen(false);
    setScannerError('');
  }

  // --- Call functions ---

  async function startCall(type: 'voice' | 'video') {
    if (!activeOther) return;
    if (!navigator.onLine) { setNotice('Calls require an internet connection.'); return; }
    const socket = getSocket();
    if (!socket) { setNotice('Connection not ready. Please try again.'); return; }
    socket.emit('call:start', {
      conversationId: active!.id,
      calleeId: activeOther.id,
      type,
    });
  }

  async function acceptIncomingCall() {
    const socket = getSocket();
    if (!socket || !callData) return;
    socket.emit('call:accept', { callId: callData.id });
    await initCallMedia(callData.type === 'video');
    setCallState('active');
    setCallStartTime(Date.now());
    startDurationTimer();
    if (incomingCallAudio) { incomingCallAudio.pause(); incomingCallAudio.remove(); setIncomingCallAudio(null); }
  }

  async function declineIncomingCall() {
    const socket = getSocket();
    if (!socket || !callData) return;
    socket.emit('call:reject', { callId: callData.id });
    setCallState('idle');
    setCallData(null);
    if (incomingCallAudio) { incomingCallAudio.pause(); incomingCallAudio.remove(); setIncomingCallAudio(null); }
  }

  async function endCall() {
    const socket = getSocket();
    if (!socket || !callData) return;
    socket.emit('call:end', { callId: callData.id });
    cleanupCall();
    setCallState('idle');
    setCallData(null);
  }

  async function initCallMedia(enableVideo: boolean) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: enableVideo,
      });
      setLocalStream(stream);
      if (enableVideo && !isVideoOff) {
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) videoTrack.enabled = !isVideoOff;
      }
      if (isMuted) {
        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) audioTrack.enabled = false;
      }
    } catch (err) {
      console.error('Failed to access media devices:', err);
      setNotice('Camera/microphone access denied.');
    }
  }

  async function startPeerConnection(isInitiator: boolean, callId: string) {
    const configuration = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    };
    const pc = new RTCPeerConnection(configuration);

    if (localStream) {
      localStream.getTracks().forEach(track => pc.addTrack(track, localStream!));
    }

    pc.ontrack = (event) => {
      const [remoteTrack] = event.streams[0]?.getTracks() || [];
      if (remoteTrack) {
        const rs = new MediaStream();
        rs.addTrack(remoteTrack);
        setRemoteStream(rs);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        const target = isInitiator ? callData?.callee_id : callData?.caller_id;
        emitCallIceCandidate(callId, JSON.stringify(event.candidate), target);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        setNotice('Call connection lost.');
      }
    };

    setPeerConnection(pc);

    if (isInitiator) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      emitCallOffer(callId, JSON.stringify(offer.sdp), callData?.callee_id);
    }

    return pc;
  }

  function startDurationTimer() {
    if (durationTimer.current) clearInterval(durationTimer.current);
    durationTimer.current = setInterval(() => {
      setCallDuration(prev => prev + 1);
    }, 1000);
  }

  function stopDurationTimer() {
    if (durationTimer.current) {
      clearInterval(durationTimer.current);
      durationTimer.current = null;
    }
  }

  function cleanupCall() {
    stopDurationTimer();
    setCallDuration(0);
    setCallStartTime(0);
    if (localStream) {
      localStream.getTracks().forEach(t => t.stop());
      setLocalStream(null);
    }
    setRemoteStream(null);
    if (peerConnection) {
      peerConnection.close();
      setPeerConnection(null);
    }
    if (incomingCallAudio) {
      incomingCallAudio.pause();
      incomingCallAudio.remove();
      setIncomingCallAudio(null);
    }
  }

  function formatDuration(seconds: number) {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  }

  async function requestNotificationPermission() {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setNotificationPermission(perm);
  }

  useEffect(() => {
    loadConversations();
    loadFriends();
    loadRequests();
    loadOnline().catch(() => {});
    loadBlocked().catch(() => {});
    requestNotificationPermission();
    refreshPendingCount();
  }, []);

  // PWA install prompt
  useEffect(() => {
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const updateInstalled = () => setIsInstalled(Boolean((navigator as any).standalone) || Boolean(mq?.matches));
    updateInstalled();
    const onBeforeInstall = (e: any) => { e.preventDefault(); setInstallPrompt(e); };
    const onInstalled = () => { setIsInstalled(true); setInstallPrompt(null); };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    mq?.addEventListener?.('change', updateInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      mq?.removeEventListener?.('change', updateInstalled);
    };
  }, []);

  // Online/offline + sync
  useEffect(() => {
    const off = onNetworkChange(async (online) => {
      setIsOnlineState(online);
      if (online) {
        setNotice('Back online. Syncing pending messages...');
        try {
          const res = await syncOutbox();
          await refreshPendingCount();
          void p2pManager.syncPendingToServer();
          if (activeId) await loadMessagesForConversation(activeId);
          await loadConversations();
          if (res.synced > 0) setNotice(`Synced ${res.synced} pending message${res.synced === 1 ? '' : 's'}.`);
          else if (res.failed > 0) setNotice('Some pending messages could not be sent.');
          else setNotice('');
        } catch {
          await refreshPendingCount();
        }
      } else {
        setNotice('You are offline. Messages you send will be queued.');
      }
    });
    const unsubSync = onSyncChange(() => { refreshPendingCount(); if (activeId) loadMessagesForConversation(activeId); });
    // Try syncing on mount (in case there were pending items from a previous session)
    if (navigator.onLine) { syncOutbox().then(() => { refreshPendingCount(); if (activeId) loadMessagesForConversation(activeId); }).catch(() => {}); void p2pManager.syncPendingToServer(); }
    return () => { off(); unsubSync(); };
  }, [activeId]);

  // Nearby P2P init
  useEffect(() => {
    if (!user?.id) return;
    void p2pManager.init(user.id, user.display_name || user.username);
    const unsub = p2pManager.subscribe(() => {
      setP2pState(p2pManager.getStatus());
      setP2pPeerCount(p2pManager.peers.size);
    });
    setP2pState(p2pManager.getStatus());
    setP2pPeerCount(p2pManager.peers.size);
    return unsub;
  }, [user?.id, user?.display_name, user?.username]);

  async function loadMessagesForConversation(conversationId: string) {
    setLoadingMessages(true);
    try {
      const res = await api.get(`/conversations/${conversationId}/messages`);
      const serverMessages = res.data.messages || [];
      await cacheMessages(conversationId, serverMessages).catch(() => {});
      // Clean outbox items that are already confirmed on server
      const serverClientIds = new Set(serverMessages.map((m: any) => m.client_id).filter(Boolean));
      if (serverClientIds.size > 0) {
        const outboxAll = await getOutboxItems().catch(() => []);
        for (const oi of outboxAll) {
          if (serverClientIds.has(oi.clientId)) {
            await removeFromOutbox(oi.clientId).catch(() => {});
            await deleteMessageLocal(oi.clientId).catch(() => {});
          }
        }
      }
      // merge any pending outbox messages for this conversation
      const outbox = await getOutboxItems().catch(() => []);
      const pendingForConv = outbox.filter(i => i.conversationId === conversationId);
      const pendingMsgs = pendingForConv.map(item => ({
        id: item.clientId,
        client_id: item.clientId,
        conversation_id: item.conversationId,
        sender_id: user?.id,
        type: item.attachment ? (item.attachment.type.startsWith('image/') ? 'image' : 'file') : 'text',
        body: item.body || null,
        reply_to_id: item.replyToId || null,
        is_edited: 0,
        is_deleted: 0,
        created_at: item.createdAt,
        updated_at: item.createdAt,
        sender_name: user?.display_name,
        sender_avatar: user?.avatar_url || null,
        attachments: item.attachment ? [{ id: `local-att-${item.clientId}`, file_name: item.attachment.name, file_path: '', mime_type: item.attachment.type, size_bytes: item.attachment.data.byteLength, _local: true }] : [],
        _pending: item.status === 'pending',
        _failed: item.status === 'failed',
        _error: item.lastError,
      } as any));
      const merged = [...serverMessages];
      for (const pm of pendingMsgs) {
        if (!merged.some((m: any) => m.id === pm.id || (m.client_id && m.client_id === pm.client_id))) {
          merged.push(pm);
        }
      }
      merged.sort((a: any, b: any) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
      setMessages(merged);
      scrollToBottom();
    } catch (err) {
      // Offline fallback: load from cache
      const cached = await getCachedMessages(conversationId).catch(() => []);
      // also merge pending outbox
      const outbox = await getOutboxItems().catch(() => []);
      const pendingForConv = outbox.filter(i => i.conversationId === conversationId);
      const pendingMsgs = pendingForConv.map(item => ({
        id: item.clientId,
        client_id: item.clientId,
        conversation_id: item.conversationId,
        sender_id: user?.id,
        type: item.attachment ? (item.attachment.type.startsWith('image/') ? 'image' : 'file') : 'text',
        body: item.body || null,
        reply_to_id: item.replyToId || null,
        is_edited: 0,
        is_deleted: 0,
        created_at: item.createdAt,
        updated_at: item.createdAt,
        sender_name: user?.display_name,
        sender_avatar: user?.avatar_url || null,
        attachments: item.attachment ? [{ id: `local-att-${item.clientId}`, file_name: item.attachment.name, file_path: '', mime_type: item.attachment.type, size_bytes: item.attachment.data.byteLength, _local: true }] : [],
        _pending: item.status === 'pending',
        _failed: item.status === 'failed',
        _error: item.lastError,
      } as any));
      const merged = [...(cached as any[])];
      for (const pm of pendingMsgs) {
        if (!merged.some((m: any) => m.id === pm.id || (m.client_id && m.client_id === pm.client_id))) merged.push(pm);
      }
      merged.sort((a: any, b: any) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
      setMessages(merged);
      scrollToBottom();
    } finally {
      setLoadingMessages(false);
    }
  }

  useEffect(() => {
    if (!activeId) return;
    loadMessagesForConversation(activeId);
    api.post(`/conversations/${activeId}/read`).then(() => loadConversations()).catch(() => {});
    getSocket()?.emit('conversation:join', { conversationId: activeId });
    setMsgSearch(''); setMsgSearchResults([]);
    try { setText(localStorage.getItem(draftKey(activeId)) || ''); } catch { setText(''); }
  }, [activeId]);

  // Save draft per conversation so typed text is not lost.
  useEffect(() => {
    if (!activeId) return;
    try {
      const key = draftKey(activeId);
      if (text) localStorage.setItem(key, text);
      else localStorage.removeItem(key);
    } catch {}
  }, [text, activeId]);

  useEffect(() => { scrollToBottom(); }, [messages.length]);

  function scrollToBottom() {
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  }

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const onNew = ({ message }: { message: any }) => {
      const isActiveConv = message.conversation_id === activeId;
      const isHidden = document.hidden;
      if (!isActiveConv || isHidden) {
        if (notificationPermission === 'granted') {
          const conv = conversations.find(c => c.id === message.conversation_id);
          const other = conv?.members.find(m => m.id !== user?.id);
          const notif = new Notification(message.sender_name || 'New message', {
            body: message.body || 'New message',
            icon: getAssetUrl(message.sender_avatar) || '/logo.svg',
            tag: message.conversation_id,
          });
          notif.onclick = () => {
            setActiveId(message.conversation_id);
            setTab('chats');
            setMobileShowList(false);
            window.focus();
            notif.close();
          };
        }
      }
      if (message.conversation_id === activeId) {
        setMessages(prev => {
          // dedupe by server id or client_id
          if (prev.some(m => m.id === message.id)) return prev;
          if (message.client_id && prev.some((m: any) => m.id === message.client_id || m.client_id === message.client_id)) {
            // replace local pending with server message
            return prev.map((m: any) => (m.id === message.client_id || m.client_id === message.client_id) ? message : m);
          }
          return [...prev, message];
        });
        // if this was our own message synced from another tab/device, clean local outbox copy
        if (message.client_id) {
          deleteMessageLocal(message.client_id).catch(() => {});
          if (message.sender_id === user?.id) removeFromOutbox(message.client_id).catch(() => {});
        }
        if (message.sender_id !== user?.id) {
          api.post(`/conversations/${message.conversation_id}/read`).catch(() => {});
          socket.emit('messages:read', { conversationId: message.conversation_id });
        }
      }
      // cache incoming message
      upsertMessage({ ...message, _pending: false, _failed: false }).catch(() => {});
      loadConversations();
    };
    const onUpdated = ({ message }: { message: Message }) => {
      setMessages(prev => prev.map(m => m.id === message.id ? message : m));
      upsertMessage({ ...(message as any), _pending: false, _failed: false }).catch(() => {});
      loadConversations();
    };
    const onRead = ({ conversationId, userId: readerId }: any) => {
      if (conversationId === activeId && readerId !== user?.id) {
        // refresh to reflect read state (simple approach)
        loadConversations();
      }
    };
    const onTyping = ({ conversationId, userId: uid, isTyping }: any) => {
      if (uid === user?.id) return;
      setTypingMap(prev => {
        const list = new Set(prev[conversationId] || []);
        if (isTyping) list.add(uid); else list.delete(uid);
        return { ...prev, [conversationId]: Array.from(list) };
      });
    };
    const onPresence = ({ userId: uid, online }: any) => {
      setOnlineIds(prev => {
        const next = new Set(prev);
        if (online) next.add(uid); else next.delete(uid);
        return next;
      });
      loadConversations();
    };
    const onConvUpdated = () => { loadConversations(); loadRequests(); loadFriends(); };

    const onReaction = ({ conversationId, messageId, reactions }: any) => {
      if (conversationId !== activeId) return;
      setMessages(prev => prev.map(m => m.id === messageId ? { ...m, reactions } : m));
    };
    const onPinned = ({ conversationId, pins }: any) => {
      if (conversationId !== activeId) return;
      setPinnedMessages(pins || []);
    };
    const onDisappearing = ({ conversationId, disappearingSeconds }: any) => {
      if (conversationId === activeId) loadConversations().catch(() => {});
    };

    socket.on('message:new', onNew);
    socket.on('message:updated', onUpdated);
    socket.on('messages:read', onRead);
    socket.on('typing:update', onTyping);
    socket.on('presence:update', onPresence);
    socket.on('conversation:updated', onConvUpdated);
    socket.on('message:reaction', onReaction);
    socket.on('message:pinned', onPinned);
    socket.on('conversation:disappearing', onDisappearing);

    // Call events
    const onCallIncomingHandler = (payload: any) => {
      setCallData(payload);
      setCallState('incoming');
      // Play incoming call ringtone
      const audio = new Audio('https://actions.google.com/sounds/v1/alarms/beep_short.ogg');
      audio.loop = true;
      audio.play().catch(() => {});
      setIncomingCallAudio(audio);
    };
    const onCallRingingHandler = (payload: any) => {
      setNotice('Calling...');
    };
    const onCallAcceptedHandler = (payload: any) => {
      setNotice('Call accepted. Connecting...');
      setCallState('active');
      setCallStartTime(Date.now());
      startDurationTimer();
      startPeerConnection(true, payload.callId).catch(() => {});
    };
    const onCallRejectedHandler = (payload: any) => {
      setNotice('Call was rejected.');
      setCallState('idle');
      setCallData(null);
    };
    const onCallEndedHandler = (payload: any) => {
      setNotice('Call ended.');
      cleanupCall();
      setCallState('idle');
      setCallData(null);
    };
    const onCallMissedHandler = (payload: any) => {
      setNotice('Call missed.');
      cleanupCall();
      setCallState('idle');
      setCallData(null);
    };
    const onCallBusyHandler = (payload: any) => {
      setNotice(payload.reason || 'User is busy.');
      setCallState('idle');
      setCallData(null);
    };
    const onCallOfferHandler = (payload: any) => {
      startPeerConnection(false, payload.callId).then(async (pc) => {
        const offer = new RTCSessionDescription(JSON.parse(payload.sdp));
        await pc.setRemoteDescription(offer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        emitCallAnswer(payload.callId, JSON.stringify(answer.sdp), payload.from);
      }).catch(err => console.error('Error handling call offer:', err));
    };
    const onCallAnswerHandler = (payload: any) => {
      if (peerConnection) {
        peerConnection.setRemoteDescription(new RTCSessionDescription(JSON.parse(payload.sdp))).catch(err => console.error('Error setting remote description:', err));
      }
    };
    const onCallIceCandidateHandler = (payload: any) => {
      if (peerConnection) {
        peerConnection.addIceCandidate(new RTCIceCandidate(JSON.parse(payload.candidate))).catch(err => console.error('Error adding ice candidate:', err));
      }
    };

    socket.on('call:incoming', onCallIncomingHandler);
    socket.on('call:ringing', onCallRingingHandler);
    socket.on('call:accepted', onCallAcceptedHandler);
    socket.on('call:rejected', onCallRejectedHandler);
    socket.on('call:ended', onCallEndedHandler);
    socket.on('call:missed', onCallMissedHandler);
    socket.on('call:busy', onCallBusyHandler);
    socket.on('call:offer', onCallOfferHandler);
    socket.on('call:answer', onCallAnswerHandler);
    socket.on('call:ice-candidate', onCallIceCandidateHandler);

    const onConnect = () => {
      loadConversations().catch(() => {});
      if (activeId) loadMessagesForConversation(activeId).catch(() => {});
      if (navigator.onLine) syncOutbox().then(() => refreshPendingCount()).catch(() => {});
    };
    socket.on('connect', onConnect);

    if (notificationPermission === 'granted') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          // Clear any pending notifications when user returns
        }
      });
    }

    return () => {
      socket.off('message:new', onNew);
      socket.off('message:updated', onUpdated);
      socket.off('messages:read', onRead);
      socket.off('typing:update', onTyping);
      socket.off('presence:update', onPresence);
      socket.off('conversation:updated', onConvUpdated);
      socket.off('message:reaction', onReaction);
      socket.off('message:pinned', onPinned);
      socket.off('conversation:disappearing', onDisappearing);
      socket.off('call:incoming', onCallIncomingHandler);
      socket.off('call:ringing', onCallRingingHandler);
      socket.off('call:accepted', onCallAcceptedHandler);
      socket.off('call:rejected', onCallRejectedHandler);
      socket.off('call:ended', onCallEndedHandler);
      socket.off('call:missed', onCallMissedHandler);
      socket.off('call:busy', onCallBusyHandler);
      socket.off('call:offer', onCallOfferHandler);
      socket.off('call:answer', onCallAnswerHandler);
      socket.off('call:ice-candidate', onCallIceCandidateHandler);
      socket.off('connect', onConnect);
      document.removeEventListener('visibilitychange', () => {});
    };
  }, [activeId, user?.id]);

  // Cleanup call/recording on unmount
  useEffect(() => {
    return () => {
      cleanupCall();
      stopDurationTimer();
      cancelVoiceRecordingRef.current = true;
      try { mediaRecorderRef.current?.stop(); } catch {}
      if (recordingStreamRef.current) recordingStreamRef.current.getTracks().forEach(t => t.stop());
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    };
  }, []);

  // Bind media streams to video elements
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [localStream, remoteStream]);

  function handleTyping(value: string) {
    setText(value);
    const socket = getSocket();
    if (!socket || !activeId) return;
    socket.emit('typing:start', { conversationId: activeId });
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => socket.emit('typing:stop', { conversationId: activeId }), 1200);
  }

  function makeClientId() {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
    return 'cid-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  }

  function getSupportedAudioMimeType() {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ];
    for (const type of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) return type;
    }
    return '';
  }

  async function sendFileAsMessage(fileToSend: File, bodyText = '') {
    if (!activeId || sending) return;
    if (editing) {
      setNotice('Finish editing the message before sending a voice note.');
      return;
    }
    const clientId = makeClientId();
    const body = bodyText.trim();
    const replyToId = replyTo?.id || null;
    const createdAt = new Date().toISOString();
    const attachmentData = await fileToSend.arrayBuffer();
    const attachmentMeta = { name: fileToSend.name, type: fileToSend.type || 'application/octet-stream', data: attachmentData as ArrayBuffer };

    const localMessage: any = {
      id: clientId,
      client_id: clientId,
      conversation_id: activeId,
      sender_id: user?.id,
      type: fileToSend.type.startsWith('image/') ? 'image' : 'file',
      body: body || null,
      reply_to_id: replyToId,
      is_edited: 0,
      is_deleted: 0,
      created_at: createdAt,
      updated_at: createdAt,
      sender_name: user?.display_name,
      sender_avatar: user?.avatar_url || null,
      attachments: [{ id: `local-att-${clientId}`, file_name: fileToSend.name, file_path: '', mime_type: fileToSend.type || 'application/octet-stream', size_bytes: fileToSend.size, _local: true, _localUrl: URL.createObjectURL(fileToSend) }],
      reply_to: replyTo ? { id: replyTo.id, body: replyTo.body, sender_id: replyTo.sender_id, is_deleted: replyTo.is_deleted } : null,
      _pending: true,
      _failed: false,
    };

    try {
      await addToOutbox({
        clientId,
        conversationId: activeId,
        body,
        replyToId,
        createdAt,
        status: 'pending',
        attempts: 0,
        attachment: attachmentMeta,
      });
      await upsertMessage({ ...localMessage });
    } catch (err) {
      console.error('Failed to persist offline message', err);
      setNotice('Could not save message locally. Please try again.');
      return;
    }

    setMessages(prev => [...prev, localMessage]);
    setText(''); setReplyTo(null); setFile(null);
    getSocket()?.emit('typing:stop', { conversationId: activeId });
    await refreshPendingCount();
    scrollToBottom();

    if (navigator.onLine) {
      syncOutbox().then(async () => {
        await refreshPendingCount();
        if (activeId) await loadMessagesForConversation(activeId);
        loadConversations().catch(() => {});
      }).catch(() => { refreshPendingCount(); });
    } else {
      setNotice('Offline. Voice message queued and will send automatically when connection returns.');
    }
  }

  function stopRecordingTimer() {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }

  function cleanupVoiceRecording() {
    stopRecordingTimer();
    setIsRecordingVoice(false);
    setRecordingSeconds(0);
    mediaRecorderRef.current = null;
    recordingChunksRef.current = [];
    if (recordingStreamRef.current) {
      recordingStreamRef.current.getTracks().forEach(t => t.stop());
      recordingStreamRef.current = null;
    }
  }

  async function startVoiceRecording() {
    if (!activeId) { setNotice('Select a conversation first.'); return; }
    if (isRecordingVoice) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Voice recording is not supported on this device/browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recordingStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordingChunksRef.current = [];
      cancelVoiceRecordingRef.current = false;
      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recordingChunksRef.current.push(e.data); };
      recorder.onerror = () => {
        setNotice('Voice recording failed.');
        cleanupVoiceRecording();
      };
      recorder.onstop = async () => {
        const cancelled = cancelVoiceRecordingRef.current;
        const chunks = recordingChunksRef.current.slice();
        const actualMime = recorder.mimeType || mimeType || 'audio/webm';
        cleanupVoiceRecording();
        if (cancelled) return;
        const blob = new Blob(chunks, { type: actualMime });
        if (!blob.size) { setNotice('No audio was recorded.'); return; }
        const ext = actualMime.includes('ogg') ? 'ogg' : actualMime.includes('mp4') ? 'm4a' : 'webm';
        const file = new File([blob], `voice-message-${Date.now()}.${ext}`, { type: actualMime });
        await sendFileAsMessage(file);
      };
      recorder.start();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);
      stopRecordingTimer();
      recordingTimerRef.current = setInterval(() => setRecordingSeconds(s => s + 1), 1000);
    } catch (err: any) {
      console.error('Voice recording error', err);
      if (err?.name === 'NotAllowedError') setNotice('Microphone permission was denied.');
      else setNotice('Could not start voice recording.');
      cleanupVoiceRecording();
    }
  }

  function stopVoiceRecording(send = true) {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    cancelVoiceRecordingRef.current = !send;
    if (recorder.state !== 'inactive') recorder.stop();
    if (!send) {
      // stream/timer cleaned in onstop
    }
  }

  async function sendMessage(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activeId || sending) return;
    if (!text.trim() && !file) return;
    if (editing) {
      if (!navigator.onLine) { setNotice('Editing messages requires an internet connection.'); return; }
      try {
        await api.patch(`/conversations/${activeId}/messages/${editing.id}`, { body: text.trim() });
        setEditing(null);
        setText('');
      } catch (err: any) {
        setNotice(err?.response?.data?.message || 'Failed to edit message.');
      }
      return;
    }

    const clientId = makeClientId();
    const body = text.trim();
    const replyToId = replyTo?.id || null;
    const createdAt = new Date().toISOString();
    const attachmentData = file ? await file.arrayBuffer() : null;
    const attachmentMeta = file ? { name: file.name, type: file.type || 'application/octet-stream', data: attachmentData as ArrayBuffer } : null;

    const localMessage: any = {
      id: clientId,
      client_id: clientId,
      conversation_id: activeId,
      sender_id: user?.id,
      type: file ? (file.type.startsWith('image/') ? 'image' : 'file') : 'text',
      body: body || null,
      reply_to_id: replyToId,
      is_edited: 0,
      is_deleted: 0,
      created_at: createdAt,
      updated_at: createdAt,
      sender_name: user?.display_name,
      sender_avatar: user?.avatar_url || null,
      attachments: file ? [{ id: `local-att-${clientId}`, file_name: file.name, file_path: '', mime_type: file.type || 'application/octet-stream', size_bytes: file.size, _local: true, _localUrl: URL.createObjectURL(file) }] : [],
      reply_to: replyTo ? { id: replyTo.id, body: replyTo.body, sender_id: replyTo.sender_id, is_deleted: replyTo.is_deleted } : null,
      _pending: true,
      _failed: false,
    };

    // Persist to outbox + local message store first (never lose)
    try {
      await addToOutbox({
        clientId,
        conversationId: activeId,
        body,
        replyToId,
        createdAt,
        status: 'pending',
        attempts: 0,
        attachment: attachmentMeta,
      });
      await upsertMessage({ ...localMessage });
    } catch (err) {
      console.error('Failed to persist offline message', err);
      setNotice('Could not save message locally. Please try again.');
      return;
    }

    // Optimistic UI update
    setMessages(prev => [...prev, localMessage]);
    setText(''); setReplyTo(null); setFile(null);
    getSocket()?.emit('typing:stop', { conversationId: activeId });
    await refreshPendingCount();
    scrollToBottom();

    // Try to sync now if online
    if (navigator.onLine) {
      syncOutbox().then(async () => {
        await refreshPendingCount();
        // reload messages to replace pending with server versions
        if (activeId) await loadMessagesForConversation(activeId);
        loadConversations().catch(() => {});
      }).catch(() => { refreshPendingCount(); });
    } else {
      setNotice('Offline. Message queued and will send automatically when connection returns.');
    }
  }

  async function startDirect(userId: string) {
    if (!navigator.onLine) { setNotice('Starting a new conversation requires an internet connection.'); return; }
    try {
      const res = await api.post('/conversations/direct', { userId });
      await loadConversations();
      setActiveId(res.data.conversation.id);
      setTab('chats');
      setMobileShowList(false);
      navigate('/messages');
    } catch (err: any) {
      setNotice(err?.response?.data?.message || 'Could not start conversation.');
    }
  }

  async function searchUsers() {
    if (userSearch.trim().length < 2) { setSearchResults([]); return; }
    if (!navigator.onLine) { setNotice('Searching users requires an internet connection.'); return; }
    try {
      const res = await api.get('/users/search', { params: { q: userSearch.trim() } });
      setSearchResults(res.data.users);
    } catch { setNotice('Could not search users right now.'); }
  }

  async function sendFriendRequest(userId: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try {
      const res = await api.post('/friends/requests', { userId });
      if (res.data?.accepted) {
        setNotice('Friend request accepted. You can start chatting now.');
        await Promise.all([loadRequests(), loadFriends(), loadConversations(), loadSuggestions()]);
        if (profilePreview?.user?.id === userId) await openProfilePreviewById(userId);
        if (res.data.conversationId) { setActiveId(res.data.conversationId); setTab('chats'); setMobileShowList(false); }
      } else {
        setNotice('Friend request sent.');
        await Promise.all([loadRequests(), loadSuggestions()]);
        if (profilePreview?.user?.id === userId) await openProfilePreviewById(userId);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Could not send request.';
      setNotice(msg);
      loadRequests().catch(() => {});
      loadFriends().catch(() => {});
      loadSuggestions().catch(() => {});
    }
  }
  async function acceptRequest(id: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try {
      const res = await api.post(`/friends/requests/${id}/accept`);
      await Promise.all([loadRequests(), loadFriends(), loadConversations(), loadSuggestions()]);
      if (profilePreview?.requestId === id) await openProfilePreviewById(profilePreview.user.id);
      if (res.data.conversationId) { setActiveId(res.data.conversationId); setTab('chats'); setMobileShowList(false); }
    } catch (err: any) { setNotice(err?.response?.data?.message || 'Could not accept request.'); }
  }
  async function rejectRequest(id: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try { await api.post(`/friends/requests/${id}/reject`); await Promise.all([loadRequests(), loadSuggestions()]); setNotice('Request declined.'); if (profilePreview?.requestId === id) await openProfilePreviewById(profilePreview.user.id); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not reject request.'); }
  }
  async function cancelRequest(id: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try { await api.post(`/friends/requests/${id}/cancel`); await Promise.all([loadRequests(), loadSuggestions()]); setNotice('Friend request cancelled.'); if (profilePreview?.requestId === id) await openProfilePreviewById(profilePreview.user.id); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not cancel request.'); }
  }
  async function removeFriend(userId: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try { await api.delete(`/friends/${userId}`); await Promise.all([loadFriends(), loadConversations(), loadSuggestions()]); setNotice('Friend removed.'); if (profilePreview?.user?.id === userId) await openProfilePreviewById(userId); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not remove friend.'); }
  }
  async function blockUser(userId: string) {
    if (!navigator.onLine) { setNotice('Blocking a user requires an internet connection.'); return; }
    try { await api.post('/blocks', { userId }); setNotice('User blocked.'); loadFriends(); loadConversations(); loadBlocked(); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not block user.'); }
  }
  async function unblockUser(userId: string) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try { await api.delete(`/blocks/${userId}`); setNotice('User unblocked.'); loadBlocked(); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not unblock user.'); }
  }
  async function deleteConversation(id: string) {
    if (!navigator.onLine) { setNotice('Deleting a conversation requires an internet connection.'); return; }
    try { await api.delete(`/conversations/${id}`); if (activeId === id) { setActiveId(null); setMessages([]); } loadConversations(); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not delete conversation.'); }
  }
  async function toggleMute(id: string, muted: boolean) {
    if (!navigator.onLine) { setNotice('This action requires an internet connection.'); return; }
    try { await api.post(`/conversations/${id}/mute`, { muted }); loadConversations(); }
    catch (err: any) { setNotice(err?.response?.data?.message || 'Could not update mute setting.'); }
  }

  async function doMsgSearch() {
    if (!activeId || !msgSearch.trim()) { setMsgSearchResults([]); return; }
    if (!navigator.onLine) { setNotice('Searching messages requires an internet connection.'); return; }
    try {
      const res = await api.get(`/conversations/${activeId}/search`, { params: { q: msgSearch.trim() } });
      setMsgSearchResults(res.data.messages);
    } catch { setNotice('Could not search messages right now.'); }
  }

  async function createGroup() {
    if (!groupTitle.trim() || groupMembers.length === 0) { setNotice('Enter a group name and select members.'); return; }
    if (!navigator.onLine) { setNotice('Creating a group requires an internet connection.'); return; }
    try {
      const res = await api.post('/conversations/group', { title: groupTitle.trim(), memberIds: groupMembers });
      setShowGroup(false); setGroupTitle(''); setGroupMembers([]);
      await loadConversations();
      setActiveId(res.data.conversation.id);
      setTab('chats');
      setMobileShowList(false);
    } catch (err: any) {
      setNotice(err?.response?.data?.message || 'Could not create group.');
    }
  }

  async function unblock(userId: string) { await unblockUser(userId); }

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!navigator.onLine) { setNotice('Updating your profile requires an internet connection.'); return; }
    const fd = new FormData(e.currentTarget);
    try {
      await api.patch('/users/me', {
        displayName: fd.get('displayName'),
        bio: fd.get('bio'),
        statusMessage: fd.get('statusMessage'),
      });
      await refreshMe();
      setNotice('Profile updated.');
    } catch (err: any) { setNotice(err?.response?.data?.message || 'Could not update profile.'); }
  }
  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!navigator.onLine) { setNotice('Uploading an avatar requires an internet connection.'); return; }
    const fd = new FormData();
    fd.append('avatar', f);
    try {
      await api.post('/users/me/avatar', fd);
      await refreshMe();
      setNotice('Avatar updated.');
    } catch (err: any) { setNotice(err?.response?.data?.message || 'Could not upload avatar.'); }
  }

  const filteredConversations = conversations.filter(c => {
    if (page === 'groups' && c.type !== 'group') return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const other = otherMember(c);
    const title = c.type === 'group' ? c.title : other?.display_name;
    return (title || '').toLowerCase().includes(q) || (other?.username || '').toLowerCase().includes(q);
  });

  function convTitle(c: Conversation) {
    if (c.type === 'group') return c.title || 'Group';
    const o = otherMember(c);
    return o?.display_name || 'Conversation';
  }
  function convAvatar(c: Conversation) {
    if (c.type === 'group') return null;
    return getAssetUrl(otherMember(c)?.avatar_url);
  }
  function isOtherOnline(c: Conversation) {
    const o = otherMember(c);
    return o ? onlineIds.has(o.id) : false;
  }

  const typingInActive = activeId ? (typingMap[activeId] || []).filter(id => id !== user?.id) : [];
  const typingLabel = typingInActive.length > 0 ? 'typing...' : null;

  const navItems = [
    { id: 'messages' as const, label: 'Messages', icon: MessageCircle, path: '/messages' },
    { id: 'contacts' as const, label: 'Contacts', icon: Users, path: '/contacts' },
    { id: 'groups' as const, label: 'Groups', icon: Users, path: '/groups' },
    { id: 'calls' as const, label: 'Calls', icon: PhoneCall, path: '/calls' },
    { id: 'notifications' as const, label: 'Alerts', icon: Bell, path: '/notifications' },
    { id: 'settings' as const, label: 'Settings', icon: Settings, path: '/settings' },
  ];

  const isMessagesView = page === 'messages' || page === 'groups';
  const showMobileBottomNav = !(isMessagesView && !mobileShowList);

  return (
    <div className="h-[100dvh] bg-[var(--bg)] p-0 dark:bg-[#0B1020] sm:p-3">
      {showNearby && <NearbyPanel onClose={() => setShowNearby(false)} />}
      {showInstallHelp && !isInstalled && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#151C2E]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Download className="text-bora-600" size={20} />
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">Install Chattera</h3>
              </div>
              <button onClick={() => setShowInstallHelp(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
            </div>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Add Chattera to your home screen for a full app experience.</p>
            <div className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="font-semibold">iPhone (Safari)</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">Tap the <span className="font-medium">Share</span> button, then tap <span className="font-medium">Add to Home Screen</span>.</div>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="font-semibold">Android (Chrome)</div>
                <div className="mt-1 text-slate-600 dark:text-slate-300">Tap the browser menu (<span className="font-medium">⋮</span>), then tap <span className="font-medium">Install app</span> or <span className="font-medium">Add to Home screen</span>.</div>
              </div>
            </div>
            {installPrompt && (
              <button
                onClick={async () => { try { installPrompt.prompt(); await installPrompt.userChoice; } catch {} finally { setInstallPrompt(null); setShowInstallHelp(false); } }}
                className="btn-primary mt-4 w-full"
              >Install now</button>
            )}
            <button onClick={() => setShowInstallHelp(false)} className="btn-secondary mt-2 w-full">Close</button>
          </div>
        </div>
      )}
      <div className="mx-auto flex h-full max-w-[1680px] overflow-hidden border-slate-200/80 bg-white shadow-soft dark:border-slate-800/80 dark:bg-[#151C2E] sm:rounded-3xl sm:border">
        {/* Desktop navigation rail */}
        <aside className="hidden w-[88px] shrink-0 flex-col border-r border-slate-200 bg-slate-50/80 dark:border-slate-800/80 dark:bg-[#151C2E] lg:flex">
          <div className="flex h-[76px] items-center justify-center border-b border-slate-200 dark:border-slate-800/80">
            <LogoMark className="h-11 w-11" />
          </div>
          <nav className="flex flex-1 flex-col gap-2 p-3">
            {navItems.map(item => {
              const activeNav = page === item.id || (item.id === 'settings' && page === 'profile');
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => navigate(item.path)}
                  className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-medium transition ${activeNav ? 'bg-gradient-to-br from-bora-600 to-violet-500 text-white shadow-sm' : 'text-slate-500 hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#1B2438] dark:hover:text-white'}`}
                  title={item.label}
                >
                  <Icon size={20} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="border-t border-slate-200 p-3 dark:border-slate-800/80">
            <button onClick={() => navigate('/profile')} className={`mb-2 flex min-h-[56px] w-full flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-medium transition ${page === 'profile' ? 'bg-gradient-to-br from-bora-600 to-violet-500 text-white' : 'text-slate-500 hover:bg-white dark:text-slate-400 dark:hover:bg-[#1B2438] dark:hover:text-white'}`} title="Profile">
              <UserCircle size={20} />
              <span>Profile</span>
            </button>
            <button onClick={logout} className="flex min-h-[44px] w-full flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-red-600 dark:text-slate-400 dark:hover:bg-[#1B2438]" title="Log out">
              <LogOut size={18} />
              <span>Logout</span>
            </button>
          </div>
        </aside>

        {/* Left column */}
        <aside className={`${(!isMessagesView || mobileShowList) ? 'flex' : 'hidden'} w-full flex-col border-r border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#151C2E] md:flex ${isMessagesView ? 'md:w-[340px] lg:w-[360px]' : 'md:flex-1'} ${showMobileBottomNav ? 'pb-20 lg:pb-0' : ''}`}>
          <div className="border-b border-slate-200 p-3 sm:p-4 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <LogoMark className="h-10 w-10 shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold leading-tight text-slate-900 dark:text-white">Chattera</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span className="max-w-[140px] truncate sm:max-w-[180px]">{user?.display_name}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${isOnlineState ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'}`}>
                      {isOnlineState ? <Wifi size={10} /> : <WifiOff size={10} />}
                      {isOnlineState ? 'Online' : 'Offline'}
                    </span>
                    <button
                      onClick={() => setShowNearby(true)}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p2pState === 'connected'
                          ? 'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300'
                          : p2pState === 'connecting'
                          ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                      title="Nearby P2P messaging (works without internet when paired)"
                    >
                      <Radio size={10} />
                      {p2pState === 'connected' ? `Nearby connected${p2pPeerCount ? ` (${p2pPeerCount})` : ''}` : p2pState === 'connecting' ? 'Connecting' : 'Nearby disconnected'}
                    </button>
                    {pendingCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300" title="Messages waiting to sync">
                        <Clock size={10} /> {pendingCount} queued
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                {!isInstalled && (
                  <button
                    onClick={async () => {
                      if (installPrompt) {
                        try { installPrompt.prompt(); await installPrompt.userChoice; } catch {} finally { setInstallPrompt(null); }
                      } else {
                        setShowInstallHelp(true);
                      }
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-bora-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-bora-700"
                    title="Install app"
                  ><Download size={14} /> Install</button>
                )}
                <button onClick={toggle} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>{theme === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button>
                <button onClick={requestNotificationPermission} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 ${notificationPermission === 'granted' ? 'text-bora-600 hover:bg-bora-50 dark:hover:bg-bora-950/40' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`} title={notificationPermission === 'granted' ? 'Notifications enabled' : 'Enable notifications'}>{notificationPermission === 'granted' ? <Bell size={18} /> : <BellOff size={18}/>}</button>
                <button onClick={logout} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Log out"><LogOut size={18}/></button>
              </div>
            </div>

            {!isOnlineState && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <WifiOff size={14} className="shrink-0" />
                <span>Offline mode. You can read saved chats and queue messages.</span>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {page === 'groups' ? 'Groups' : page === 'contacts' ? 'Contacts' : page === 'settings' || page === 'profile' ? 'Account' : page === 'calls' ? 'Calls' : page === 'notifications' ? 'Notifications' : 'Messages'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {page === 'groups' ? 'Your group conversations' : page === 'contacts' ? 'Friends and requests' : page === 'settings' || page === 'profile' ? 'Profile and preferences' : page === 'calls' ? 'Call history' : page === 'notifications' ? 'Updates and alerts' : 'Recent conversations'}
                </p>
              </div>
              {isMessagesView && (
                <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={() => { setShowGroup(v=>!v); loadFriends(); }}>
                  <Users size={14}/> New group
                </button>
              )}
            </div>
          </div>

          {page === 'calls' && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="mx-auto max-w-3xl">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">Calls</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Your recent voice and video calls.</p>
                  </div>
                  <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={loadCallsHistory}>Refresh</button>
                </div>
                {callsHistory.length === 0 ? (
                  <div className="card p-6 sm:p-8">
                    <div className="flex flex-col items-center justify-center py-6 text-center">
                      <div className="rounded-2xl bg-gradient-to-br from-bora-600 to-violet-500 p-4 text-white shadow-glow">
                        <PhoneCall size={28} />
                      </div>
                      <h3 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">No call history yet</h3>
                      <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">Start a voice or video call from any direct conversation. Your recent calls will appear here.</p>
                      <button className="btn-primary mt-5" onClick={() => navigate('/messages')}><MessageCircle size={16}/> Open messages</button>
                    </div>
                  </div>
                ) : (
                  <div className="card overflow-hidden">
                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                      {callsHistory.map((c: any) => {
                        const mine = c.caller_id === user?.id;
                        const otherName = mine ? c.callee_name : c.caller_name;
                        const otherAvatar = mine ? c.callee_avatar : c.caller_avatar;
                        const missed = c.status === 'missed' || c.status === 'rejected';
                        return (
                          <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                            <Avatar src={getAssetUrl(otherAvatar)} name={otherName || 'User'} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{otherName || 'Unknown'}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${missed ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'}`}>{c.status}</span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <span>{mine ? 'Outgoing' : 'Incoming'} {c.type} call</span>
                                <span>·</span>
                                <span>{new Date(c.started_at).toLocaleString()}</span>
                                {c.duration_seconds ? <><span>·</span><span>{Math.floor(c.duration_seconds/60)}:{String(c.duration_seconds%60).padStart(2,'0')}</span></> : null}
                              </div>
                            </div>
                            <div className={`rounded-xl p-2 ${c.type === 'video' ? 'bg-violet-50 text-violet-600 dark:bg-violet-950/30 dark:text-violet-300' : 'bg-bora-50 text-bora-600 dark:bg-bora-950/30 dark:text-bora-300'}`}>
                              {c.type === 'video' ? <Video size={16} /> : <Phone size={16} />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {page === 'notifications' && (
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              <div className="mx-auto max-w-3xl">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-white">Notifications</h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Friend requests, messages, and call updates.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={loadNotifications}>Refresh</button>
                    <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={markNotificationsRead}>Mark all read</button>
                  </div>
                </div>
                {notifications.length === 0 ? (
                  <div className="card p-6 sm:p-8">
                    <div className="flex flex-col items-center justify-center py-6 text-center">
                      <div className="rounded-2xl bg-gradient-to-br from-bora-600 to-violet-500 p-4 text-white shadow-glow">
                        <Bell size={28} />
                      </div>
                      <h3 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">You're all caught up</h3>
                      <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">New notifications will appear here when there's activity on your account.</p>
                    </div>
                  </div>
                ) : (
                  <div className="card overflow-hidden">
                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                      {notifications.map((n: any) => (
                        <div key={n.id} className={`flex items-start gap-3 px-4 py-3 ${n.is_read ? '' : 'bg-bora-50/60 dark:bg-bora-950/10'}`}>
                          <div className={`mt-0.5 rounded-xl p-2 ${n.is_read ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300' : 'bg-bora-100 text-bora-700 dark:bg-bora-950/40 dark:text-bora-300'}`}>
                            <Bell size={16} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{n.title || n.type}</span>
                              {!n.is_read && <span className="h-2 w-2 rounded-full bg-bora-600" />}
                            </div>
                            {n.body && <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{n.body}</p>}
                            <div className="mt-1 text-xs text-slate-400">{n.created_at ? new Date(n.created_at).toLocaleString() : ''}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'chats' && page !== 'calls' && page !== 'notifications' && (
            <>
              <div className="p-3 space-y-2">
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input className="input !py-2.5 !pl-9" placeholder="Search conversations..." value={search} onChange={e => setSearch(e.target.value)} />
                </div>
                <button className="btn-secondary w-full !py-2 text-xs" onClick={() => { setShowGroup(v=>!v); loadFriends(); }}><Users size={14}/> New group chat</button>
                {showGroup && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                    <input className="input !py-2 mb-2" placeholder="Group name" value={groupTitle} onChange={e=>setGroupTitle(e.target.value)} />
                    <div className="max-h-32 overflow-y-auto space-y-1 mb-2">
                      {friends.map(f => (
                        <label key={f.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={groupMembers.includes(f.id)} onChange={e => setGroupMembers(prev => e.target.checked ? [...prev, f.id] : prev.filter(x=>x!==f.id))} />
                          <span className="truncate">{f.display_name}</span>
                        </label>
                      ))}
                      {friends.length === 0 && <div className="text-xs text-slate-500">Add friends first.</div>}
                    </div>
                    <button className="btn-primary w-full !py-2 text-xs" onClick={createGroup}>Create group</button>
                  </div>
                )}
              </div>
              <div className="flex-1 overflow-y-auto px-2 pb-2">
                {filteredConversations.length === 0 && <div className="p-6 text-center text-sm text-slate-500">{!isOnlineState ? 'No saved conversations available offline yet. Connect once to sync your chats.' : 'No conversations yet. Add a friend to start chatting.'}</div>}
                {filteredConversations.map(c => {
                  const other = otherMember(c);
                  const activeItem = c.id === activeId;
                  return (
                    <button key={c.id} onClick={() => { setActiveId(c.id); setMobileShowList(false); }} className={`mb-1 flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition ${activeItem ? 'bg-bora-50 dark:bg-bora-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}>
                      <div className="relative">
                        <Avatar src={convAvatar(c)} name={convTitle(c)} />
                        {c.type === 'direct' && isOtherOnline(c) && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-green-500 dark:border-slate-900" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{convTitle(c)}</span>
                          <span className="shrink-0 text-[11px] text-slate-400">{c.lastMessage ? formatTime(c.lastMessage.created_at) : ''}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {typingMap[c.id]?.length ? <span className="text-bora-600">typing...</span> : (c.lastMessage?.is_deleted ? 'Message deleted' : (c.lastMessage?.body || (c.lastMessage?.attachments?.length ? 'Attachment' : 'No messages yet')))}
                          </p>
                          {(c.unreadCount || 0) > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-bora-600 px-1.5 text-[10px] font-bold text-white">{c.unreadCount}</span>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {tab === 'friends' && (
            <div className="flex-1 overflow-y-auto p-3">
              <div className="mb-3 flex items-center gap-2 rounded-2xl bg-slate-100 p-1 dark:bg-[#1B2438]">
                {([
                  { id: 'discover', label: 'Add Friends' },
                  { id: 'requests', label: `Requests${incoming.length ? ` (${incoming.length})` : ''}` },
                  { id: 'friends', label: 'Friends' },
                ] as const).map(t => (
                  <button key={t.id} onClick={() => { setContactTab(t.id); if (t.id==='discover') loadSuggestions(); }} className={`flex-1 rounded-xl px-3 py-2 text-xs font-semibold transition ${contactTab===t.id ? 'bg-white text-slate-900 shadow-sm dark:bg-[#24304A] dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>{t.label}</button>
                ))}
              </div>

              {contactTab === 'discover' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-bora-50 to-violet-50 p-4 dark:border-slate-800/80 dark:from-bora-950/20 dark:to-violet-950/10">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">Find people on Chattera</div>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Search by name, username, Gmail, or phone. Or use a QR code.</p>
                      </div>
                      <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={() => setQrOpen(true)}>My QR</button>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <div className="relative flex-1">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input className="input !py-2.5 !pl-9" placeholder="Search by name, username, Gmail, or phone..." value={userSearch} onChange={e => setUserSearch(e.target.value)} onKeyDown={e => e.key==='Enter' && searchUsers()} />
                      </div>
                      <button className="btn-primary !px-3" onClick={searchUsers} title="Search"><Search size={16}/></button>
                    </div>
                    <div className="mt-2 flex gap-2">
                      <input className="input !py-2" placeholder="Paste QR code or username..." value={qrInput} onChange={e => setQrInput(e.target.value)} onKeyDown={e => e.key==='Enter' && handleQrLookup(qrInput)} />
                      <button className="btn-secondary !px-3 !py-2 text-xs" onClick={() => handleQrLookup(qrInput)}>Find</button>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={openQrScanner} disabled={qrScanning}>{qrScanning ? 'Starting camera...' : 'Scan QR'}</button>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Uses camera when supported (manual fallback available).</span>
                    </div>
                  </div>

                  {searchResults.length > 0 && (
                    <div>
                      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Search results</div>
                      <div className="space-y-2">
                        {searchResults.map(u => {
                          const isFriend = friends.some(f => f.id === u.id);
                          const outReq = outgoing.find(r => r.user_id === u.id);
                          const inReq = incoming.find(r => r.user_id === u.id);
                          return (
                            <div key={u.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 dark:border-slate-700/70 dark:bg-[#1B2438]">
                              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openProfilePreviewById(u.id)}>
                                <Avatar src={getAssetUrl(u.avatar_url)} name={u.display_name} />
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{u.display_name}</div>
                                  <div className="truncate text-xs text-slate-500">@{u.username}</div>
                                </div>
                              </button>
                              {isFriend ? (
                                <span className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">Friends</span>
                              ) : outReq ? (
                                <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" onClick={() => cancelRequest(outReq.id)}>Request Sent</button>
                              ) : inReq ? (
                                <button className="rounded-lg bg-bora-600 px-3 py-2 text-xs font-medium text-white hover:bg-bora-700" onClick={() => acceptRequest(inReq.id)}>Accept</button>
                              ) : (
                                <button className="btn-primary !px-3 !py-2 text-xs" onClick={() => sendFriendRequest(u.id)}>Add Friend</button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Suggested people</div>
                      <button className="text-xs font-medium text-bora-600 hover:text-bora-700 dark:text-bora-300" onClick={loadSuggestions}>Refresh</button>
                    </div>
                    {suggestions.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 p-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">No suggestions right now. Try searching by username or Gmail.</div>
                    ) : (
                      <div className="space-y-2">
                        {suggestions.map((u: any) => (
                          <div key={u.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 dark:border-slate-700/70 dark:bg-[#1B2438]">
                            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openProfilePreviewById(u.id)}>
                              <Avatar src={getAssetUrl(u.avatar_url)} name={u.display_name} />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{u.display_name}</div>
                                <div className="truncate text-xs text-slate-500">@{u.username}</div>
                              </div>
                            </button>
                            <button className="btn-primary !px-3 !py-2 text-xs" onClick={() => sendFriendRequest(u.id)}>Add</button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {contactTab === 'requests' && (
                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <button onClick={() => setRequestTab('received')} className={`rounded-lg px-3 py-2 text-xs font-semibold ${requestTab==='received' ? 'bg-bora-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-[#1B2438] dark:text-slate-300'}`}>Received ({incoming.length})</button>
                    <button onClick={() => setRequestTab('sent')} className={`rounded-lg px-3 py-2 text-xs font-semibold ${requestTab==='sent' ? 'bg-bora-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-[#1B2438] dark:text-slate-300'}`}>Sent ({outgoing.length})</button>
                  </div>
                  {requestTab === 'received' ? (
                    <div className="space-y-2">
                      {incoming.length === 0 && <div className="p-4 text-sm text-slate-500">No incoming requests.</div>}
                      {incoming.map(r => (
                        <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-700/70">
                          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openProfilePreviewById(r.user_id)}>
                            <Avatar src={getAssetUrl(r.avatar_url)} name={r.display_name} />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{r.display_name}</div>
                              <div className="truncate text-xs text-slate-500">@{r.username}</div>
                            </div>
                          </button>
                          <button className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-bora-600 p-2 text-white hover:bg-bora-700" onClick={() => acceptRequest(r.id)} title="Accept"><Check size={16}/></button>
                          <button className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300" onClick={() => rejectRequest(r.id)} title="Decline"><X size={16}/></button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {outgoing.length === 0 && <div className="p-4 text-sm text-slate-500">No sent requests.</div>}
                      {outgoing.map(r => (
                        <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 p-3 dark:border-slate-700/70">
                          <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openProfilePreviewById(r.user_id)}>
                            <Avatar src={getAssetUrl(r.avatar_url)} name={r.display_name} />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{r.display_name}</div>
                              <div className="truncate text-xs text-slate-500">Pending · @{r.username}</div>
                            </div>
                          </button>
                          <button className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" onClick={() => cancelRequest(r.id)}>Cancel</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {contactTab === 'friends' && (
                <div className="space-y-2">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Your friends</div>
                  {friends.length === 0 && <div className="p-4 text-sm text-slate-500">No friends yet. Use Add Friends to get started.</div>}
                  {friends.map(f => (
                    <div key={f.id} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => openProfilePreviewById(f.id)} title="View profile">
                        <div className="relative">
                          <Avatar src={getAssetUrl(f.avatar_url)} name={f.display_name} />
                          {onlineIds.has(f.id) ? <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-green-500 dark:border-slate-900" /> : <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white bg-slate-400 dark:border-slate-900" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{f.display_name}</div>
                          <div className="truncate text-xs text-slate-500">@{f.username}</div>
                        </div>
                      </button>
                      <button className="rounded-lg bg-bora-50 px-2.5 py-1.5 text-xs font-medium text-bora-700 hover:bg-bora-100 dark:bg-bora-950/40 dark:text-bora-300" onClick={() => startDirect(f.id)}>Message</button>
                      <button className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Remove friend" onClick={() => removeFriend(f.id)}><X size={14}/></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'settings' && (
            <div className="flex-1 overflow-y-auto p-4">
              {(!user?.avatar_url || !user?.bio) && (
                <div className="mb-4 rounded-2xl border border-bora-200 bg-gradient-to-r from-bora-50 to-violet-50 p-4 text-left dark:border-bora-900/40 dark:from-bora-950/20 dark:to-violet-950/10">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">Complete your profile</div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Add a photo and a short bio so people can recognize you. You can skip this and do it anytime.</p>
                </div>
              )}
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <Avatar src={getAssetUrl(user?.avatar_url)} name={user?.display_name || 'U'} size="lg" />
                  <label className="absolute bottom-0 right-0 cursor-pointer rounded-full bg-bora-600 p-2 text-white shadow hover:bg-bora-700">
                    <ImageIcon size={14}/>
                    <input type="file" accept="image/*" className="hidden" onChange={uploadAvatar} />
                  </label>
                </div>
                <div className="mt-3 font-semibold">{user?.display_name}</div>
                <div className="text-xs text-slate-500">@{user?.username}</div>
              </div>
              <form onSubmit={saveProfile} className="mt-6 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Display name</label>
                  <input name="displayName" className="input" defaultValue={user?.display_name} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Status message</label>
                  <input name="statusMessage" className="input" defaultValue={user?.status_message || ''} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Bio</label>
                  <textarea name="bio" className="input min-h-[90px]" defaultValue={user?.bio || ''} />
                </div>
                <button className="btn-primary w-full">Save profile</button>
              </form>
              <div className="mt-6 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Account</div>
                <div className="flex min-w-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Mail size={14} className="shrink-0"/> <span className="min-w-0 break-all">{user?.email}</span></div>
                <div className="flex min-w-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Phone size={14} className="shrink-0"/> <span className="min-w-0 break-all">{user?.phone}</span></div>
                <div className="flex min-w-0 items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><AtSign size={14} className="shrink-0"/> <span className="min-w-0 break-all">{user?.username}</span></div>
              </div>
              <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">App</div>
                <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <div className="font-medium text-slate-800 dark:text-slate-100">Offline ready</div>
                  <p className="mt-1">After your first online visit, Chattera can open offline, show saved chats, and queue messages to send later.</p>
                  {installPrompt && !isInstalled && (
                    <button className="btn-primary mt-3 !py-2 !text-xs" onClick={async () => { try { installPrompt.prompt(); await installPrompt.userChoice; } catch {} finally { setInstallPrompt(null); } }}>Install Chattera app</button>
                  )}
                  {isInstalled && <p className="mt-2 font-medium text-emerald-600 dark:text-emerald-400">App installed.</p>}
                </div>
              </div>

              <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Blocked users</div>
                {blockedUsers.length === 0 && <div className="text-sm text-slate-500">No blocked users.</div>}
                {blockedUsers.map((b:any) => (
                  <div key={b.id} className="mb-2 flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate">{b.display_name} (@{b.username})</span>
                    <button className="inline-flex min-h-[36px] shrink-0 items-center text-xs font-medium text-bora-600 hover:underline" onClick={() => unblock(b.blocked_id)}>Unblock</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>

        {/* Center column */}
        <main className={`${(!isMessagesView || mobileShowList) ? 'hidden md:flex' : 'flex'} min-w-0 flex-1 flex-col ${!isMessagesView ? 'md:hidden' : ''}`}>
          {!active ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="relative">
                <div className="absolute inset-0 rounded-full bg-bora-500/10 blur-2xl" />
                <div className="relative rounded-3xl bg-gradient-to-br from-bora-50 to-violet-50 p-6 ring-1 ring-bora-100 dark:from-bora-950/30 dark:to-violet-950/20 dark:ring-bora-900/40">
                  <LogoMark className="h-16 w-16" />
                </div>
              </div>
              <p className="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-bora-600 dark:text-bora-300">Your workspace</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Welcome to Chattera</h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-slate-500 dark:text-slate-400">Pick a conversation to start chatting, or find a friend to begin something new. Your messages stay synced and ready across devices.</p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button className="btn-primary" onClick={() => { navigate('/contacts'); setTab('friends'); setMobileShowList(true); }}><UserPlus size={16}/> Find friends</button>
                <button className="btn-secondary" onClick={() => { setShowGroup(true); loadFriends(); setMobileShowList(true); }}><Users size={16}/> Create group</button>
                {installPrompt && !isInstalled && <button className="btn-secondary" onClick={async () => { try { installPrompt.prompt(); await installPrompt.userChoice; } catch {} finally { setInstallPrompt(null); } }}>Install app</button>}
              </div>
              <div className="mt-8 grid w-full max-w-lg grid-cols-3 gap-3 text-left">
                <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-[#1B2438]/60">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">Realtime</div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Instant messages & typing</div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-[#1B2438]/60">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">Secure</div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Private account access</div>
                </div>
                <div className="rounded-2xl border border-slate-200/80 bg-white/70 p-3 dark:border-slate-800/80 dark:bg-[#1B2438]/60">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">Anywhere</div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Desktop & mobile ready</div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-2 py-2 dark:border-slate-800 sm:px-4 sm:py-3">
                <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                  <button className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 md:hidden" onClick={() => setMobileShowList(true)} aria-label="Back to conversations"><ArrowLeft size={18}/></button>
                  <Avatar src={convAvatar(active)} name={convTitle(active)} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-white">{convTitle(active)}</div>
                    <div className="truncate text-xs text-slate-500">
                      {typingLabel ? <span className="font-medium text-bora-600">{typingLabel}</span> : active.type === 'group' ? `${active.members.length} members` : (activeOther && onlineIds.has(activeOther.id) ? <span className="font-medium text-emerald-600">Online</span> : <span className="text-slate-500">{activeOther?.last_seen_at ? `Last seen ${formatTime(activeOther.last_seen_at)}` : 'Offline'}</span>)}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
                  {!isInstalled && (
                    <button
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-bora-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-bora-700"
                      title="Install app"
                      onClick={async () => {
                        if (installPrompt) {
                          try { installPrompt.prompt(); await installPrompt.userChoice; } catch {} finally { setInstallPrompt(null); }
                        } else {
                          setShowInstallHelp(true);
                        }
                      }}
                    >
                      <Download size={14} /> <span className="hidden sm:inline">Install</span>
                    </button>
                  )}
                  <button className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="Conversation details" onClick={() => setShowRight(v => !v)}><Info size={18}/></button>
                  {active.type === 'direct' && activeOther && (
                    <>
                      <button className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800" title={isOnlineState ? "Voice call" : "Voice call (requires internet)"} disabled={!isOnlineState} onClick={() => { if (!navigator.onLine) { setNotice('Calls require an internet connection.'); return; } startCall('voice'); }}><Phone size={18}/></button>
                      <button className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800" title={isOnlineState ? "Video call" : "Video call (requires internet)"} disabled={!isOnlineState} onClick={() => { if (!navigator.onLine) { setNotice('Calls require an internet connection.'); return; } startCall('video'); }}><Video size={18}/></button>
                    </>
                  )}
                </div>
              </div>

              {(!isOnlineState || pendingCount > 0) && (
                <div className={`flex items-center gap-2 border-b px-4 py-2 text-xs ${!isOnlineState ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200' : 'border-bora-100 bg-bora-50 text-bora-800 dark:border-bora-900/40 dark:bg-bora-950/20 dark:text-bora-200'}`}>
                  {!isOnlineState ? <WifiOff size={14} className="shrink-0" /> : <Clock size={14} className="shrink-0" />}
                  <span>
                    {!isOnlineState ? 'You are offline. Messages you send will be queued and sent automatically when you reconnect.' : `${pendingCount} message${pendingCount === 1 ? '' : 's'} waiting to sync.`}
                  </span>
                </div>
              )}

              <div className="flex-1 overflow-y-auto bg-slate-50/70 p-3 dark:bg-slate-950/30 sm:p-4">
                {loadingMessages && <div className="py-8 text-center text-sm text-slate-500">Loading messages...</div>}
                {!loadingMessages && messages.length === 0 && <div className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello!</div>}
                {messages.map(m => {
                  const mine = m.sender_id === user?.id;
                  return (
                    <div key={m.id} className={`mb-3 flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      {!mine && <div className="mr-2 mt-auto shrink-0"><Avatar src={getAssetUrl(m.sender_avatar)} name={m.sender_name || 'U'} size="sm" /></div>}
                      <div className={`group max-w-[88%] sm:max-w-[78%] ${mine ? 'items-end' : 'items-start'}`}>
                        {active.type === 'group' && !mine && <div className="mb-1 px-1 text-[11px] font-medium text-slate-500">{m.sender_name}</div>}
                        <div className={`relative rounded-2xl px-4 py-2.5 shadow-sm ${mine ? 'bg-gradient-to-br from-bora-600 to-violet-500 text-white rounded-br-md' : 'bg-white text-slate-800 dark:bg-[#1B2438] dark:text-slate-100 rounded-bl-md border border-slate-200/80 dark:border-slate-700/70'}`}>
                          {m.reply_to && (
                            <div className={`mb-2 rounded-lg border-l-2 px-2 py-1 text-xs ${mine ? 'border-white/60 bg-white/10 text-white/90' : 'border-bora-400 bg-slate-50 text-slate-500 dark:bg-slate-900/50 dark:text-slate-400'}`}>
                              {m.reply_to.is_deleted ? 'Deleted message' : (m.reply_to.body || 'Attachment')}
                            </div>
                          )}
                          {m.is_deleted ? (
                            <p className={`text-sm italic ${mine ? 'text-white/80' : 'text-slate-400'}`}>This message was deleted</p>
                          ) : (
                            <>
                              {m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
                              {m.attachments?.map(a => {
                                const src = (a as any)._localUrl || getAssetUrl(a.file_path) || '';
                                return (
                                <div key={a.id} className="mt-2 relative group">
                                  {a.mime_type.startsWith('image/') ? (
                                    <>
                                      {src && <button onClick={() => setMediaViewer({ url: src, type: 'image' })} className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-white/20 dark:hover:bg-black/20 rounded" title="Open full size"><X size={12}/></button>}
                                      {src ? <img src={src} alt={a.file_name} className="max-h-64 rounded-xl object-cover cursor-pointer" onClick={() => setMediaViewer({ url: src, type: 'image' })} /> : <div className="text-xs opacity-80">Image (pending upload)</div>}
                                    </>
                                  ) : a.mime_type.startsWith('video/') ? (
                                    <>
                                      {src && <button onClick={() => setMediaViewer({ url: src, type: 'video' })} className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity p-1 hover:bg-white/20 dark:hover:bg-black/20 rounded" title="Open full size"><X size={12}/></button>}
                                      {src ? <video src={src} className="max-h-72 w-full rounded-xl bg-black" controls preload="metadata" /> : <div className="text-xs opacity-80">Video (pending upload)</div>}
                                    </>
                                  ) : a.mime_type.startsWith('audio/') ? (
                                    <div className={`rounded-xl px-2 py-2 ${mine ? 'bg-white/10' : 'bg-slate-100 dark:bg-slate-700/70'}`}>
                                      <div className="mb-1 flex items-center gap-2 text-xs opacity-80">
                                        <Mic size={13} />
                                        <span className="truncate">{a.file_name || 'Voice message'}</span>
                                      </div>
                                      {src ? <audio controls preload="metadata" src={src} className="max-w-full w-[240px] sm:w-[280px]" /> : <div className="text-xs opacity-80">Audio (pending upload)</div>}
                                    </div>
                                  ) : (
                                    src ? <a href={src} target="_blank" rel="noreferrer" className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm underline ${mine ? 'bg-white/10' : 'bg-slate-100 dark:bg-slate-700'}`}>
                                      <Paperclip size={14}/> {a.file_name}
                                    </a> : <div className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${mine ? 'bg-white/10' : 'bg-slate-100 dark:bg-slate-700'}`}><Paperclip size={14}/> {a.file_name} <span className="text-[10px] opacity-70">(pending)</span></div>
                                  )}
                                </div>
                              ); })}
                            </>
                          )}
                          <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${mine ? 'text-white/75' : 'text-slate-400'}`}>
                            {m.is_edited ? <span>edited</span> : null}
                            {(m as any)._failed ? <span className="text-red-200 font-semibold">Failed</span> : (m as any)._pending ? <span>Pending</span> : null}
                            <span>{formatTime(m.created_at)}</span>
                            {mine && !((m as any)._pending || (m as any)._failed) && <CheckCheck size={13} className="opacity-80" />}
                            {mine && (m as any)._pending && <Clock size={12} className="opacity-80" />}
                            {mine && (m as any)._failed && <AlertCircle size={12} className="text-red-200" />}
                          </div>
                          {mine && (m as any)._failed && (
                            <div className="mt-1 flex justify-end">
                              <button
                                className={`text-[10px] underline ${mine ? 'text-white/80 hover:text-white' : 'text-red-500'}`}
                                onClick={async () => {
                                  try {
                                    await retryFailedOutboxItem(m.id);
                                    await refreshPendingCount();
                                    if (activeId) await loadMessagesForConversation(activeId);
                                  } catch { /* ignore */ }
                                }}
                              >Retry send</button>
                            </div>
                          )}
                        </div>
                        {!m.is_deleted && (
                          <div className={`mt-1 flex gap-1 opacity-100 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 ${mine ? 'justify-end' : 'justify-start'}`}>
                            {!((m as any)._pending || (m as any)._failed) && <button className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" title="Reply" onClick={() => { setReplyTo(m); setEditing(null); }}><Reply size={14}/></button>}
                            {mine && m.type === 'text' && !((m as any)._pending || (m as any)._failed) && <button className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" title="Edit" onClick={() => { setEditing(m); setText(m.body || ''); setReplyTo(null); }}><Edit3 size={14}/></button>}
                            {mine && !((m as any)._pending || (m as any)._failed) && <button className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30" title="Delete" onClick={async () => { await api.delete(`/conversations/${active.id}/messages/${m.id}`); }}><Trash2 size={14}/></button>}
                            {mine && (m as any)._failed && <button className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30" title="Discard failed message" onClick={async () => { await deleteMessageLocal(m.id); await removeFromOutbox(m.id).catch(()=>{}); setMessages(prev => prev.filter(x => x.id !== m.id)); refreshPendingCount(); }}><Trash2 size={14}/></button>}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {(replyTo || editing) && (
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2 text-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-bora-600">{editing ? 'Editing message' : `Replying to ${replyTo?.sender_name || 'message'}`}</div>
                    <div className="truncate text-xs text-slate-500">{editing ? editing.body : replyTo?.body}</div>
                  </div>
                  <button onClick={() => { setReplyTo(null); setEditing(null); if (editing) setText(''); }} className="rounded p-1 text-slate-400 hover:text-slate-700"><X size={16}/></button>
                </div>
              )}
              {file && (
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2 text-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center gap-2 min-w-0">
                    {file.type.startsWith('video/') ? <Video size={14} className="shrink-0 text-bora-600" /> : file.type.startsWith('image/') ? <ImageIcon size={14} className="shrink-0 text-bora-600" /> : <Paperclip size={14} className="shrink-0 text-bora-600" />}
                    <div className="truncate text-xs text-slate-600 dark:text-slate-300">{file.type.startsWith('video/') ? 'Video' : file.type.startsWith('image/') ? 'Photo' : 'File'}: {file.name}</div>
                  </div>
                  <button onClick={() => setFile(null)} className="rounded p-1 text-slate-400 hover:text-slate-700" title="Remove attachment"><X size={16}/></button>
                </div>
              )}

              <form onSubmit={sendMessage} className="border-t border-slate-200 bg-white p-2 sm:p-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-end gap-1.5 sm:gap-2">
                  <input ref={fileInputRef} type="file" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} />
                  <button type="button" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl p-2.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => fileInputRef.current?.click()} title="Attach photo, video, or file" disabled={isRecordingVoice}><Paperclip size={18}/></button>

                  {!isRecordingVoice ? (
                    <>
                      <textarea
                        className="input max-h-36 min-h-[44px] flex-1 resize-y py-2.5 sm:py-3"
                        placeholder={isOnlineState ? "Type a message..." : "Offline: type a message to queue it..."}
                        value={text}
                        onChange={e => handleTyping(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
                        rows={1}
                      />
                      {text.trim() || file ? (
                        <button type="submit" className="btn-primary inline-flex min-h-[44px] min-w-[48px] !px-3 !py-3 sm:!px-4" disabled={sending || (!text.trim() && !file)} title={isOnlineState ? "Send message" : "Queue message (will send when online)"}>
                          <Send size={18}/>
                        </button>
                      ) : (
                        <button type="button" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-bora-600 to-violet-500 text-white hover:brightness-110" onClick={startVoiceRecording} title="Record voice message" aria-label="Record voice message">
                          <Mic size={18}/>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="flex min-h-[44px] flex-1 items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm dark:border-red-900/40 dark:bg-red-950/20">
                        <span className="inline-flex h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                        <span className="font-medium text-red-700 dark:text-red-300">Recording...</span>
                        <span className="ml-auto font-mono text-xs text-red-600 dark:text-red-300">{formatDuration(recordingSeconds)}</span>
                      </div>
                      <button type="button" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" onClick={() => stopVoiceRecording(false)} title="Cancel recording" aria-label="Cancel recording">
                        <X size={18}/>
                      </button>
                      <button type="button" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-bora-600 to-violet-500 text-white hover:brightness-110" onClick={() => stopVoiceRecording(true)} title="Send voice message" aria-label="Send voice message">
                        <Send size={18}/>
                      </button>
                    </>
                  )}
                </div>
                <div className="mt-2 hidden items-center justify-between px-1 text-[11px] text-slate-400 sm:flex">
                  <span>{isRecordingVoice ? 'Recording voice message. Tap send to send or X to cancel.' : (isOnlineState ? 'Press Enter to send, Shift+Enter for a new line' : 'You are offline. Queued messages will send automatically.')}</span>
                  {pendingCount > 0 && <span className="font-medium text-amber-600 dark:text-amber-400">{pendingCount} queued</span>}
                </div>
                {pendingCount > 0 && !isOnlineState && !isRecordingVoice && <div className="mt-2 px-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 sm:hidden">{pendingCount} queued</div>}
              </form>
            </>
          )}
        </main>

        {/* Right column */}
        {active && showRight && (
          <>
            <div className="fixed inset-0 z-30 bg-slate-900/30 xl:hidden" onClick={() => setShowRight(false)} />
            <aside className="fixed inset-y-0 right-0 z-40 flex w-[320px] max-w-[90vw] flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 xl:static xl:z-auto xl:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-800">
              <h3 className="font-semibold text-slate-900 dark:text-white">Conversation info</h3>
              <button className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 xl:hidden" onClick={() => setShowRight(false)} aria-label="Close details"><X size={18}/></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="flex flex-col items-center text-center">
                <Avatar src={convAvatar(active)} name={convTitle(active)} size="lg" />
                <div className="mt-3 font-semibold">{convTitle(active)}</div>
                {active.type === 'direct' && activeOther && (
                  <>
                    <div className="text-sm text-slate-500">@{activeOther.username}</div>
                    <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">{activeOther.status_message || 'No status message'}</div>
                    <div className="mt-3 flex items-center gap-2 text-xs">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${onlineIds.has(activeOther.id) ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                        <span className={`h-2 w-2 rounded-full ${onlineIds.has(activeOther.id) ? 'bg-green-500' : 'bg-slate-400'}`} />
                        {onlineIds.has(activeOther.id) ? 'Online' : 'Offline'}
                      </span>
                      {activeOther?.last_seen_at && !onlineIds.has(activeOther.id) && (
                        <div className="text-[10px] text-slate-500 mt-0.5">Last seen {formatTime(activeOther.last_seen_at)}</div>
                      )}
                    </div>
                  </>
                )}
                {active.type === 'group' && <div className="text-sm text-slate-500">{active.members.length} members</div>}
              </div>

              {active.type === 'group' && (
                <div className="mt-6">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Members</div>
                  <div className="space-y-2">
                    {active.members.map(m => (
                      <div key={m.id} className="flex items-center gap-2">
                        <Avatar src={getAssetUrl(m.avatar_url)} name={m.display_name} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{m.display_name}</div>
                          <div className="truncate text-xs text-slate-500">@{m.username}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-6 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Actions</div>
                <button className="btn-secondary w-full !justify-start" onClick={() => toggleMute(active.id, !active.is_muted)}>
                  <BellOff size={16}/> {active.is_muted ? 'Unmute conversation' : 'Mute conversation'}
                </button>
                {active.type === 'direct' && activeOther && (
                  <button className="btn-secondary w-full !justify-start" onClick={() => blockUser(activeOther.id)}>
                    <Ban size={16}/> Block user
                  </button>
                )}
                <button className="btn-secondary w-full !justify-start !text-red-600 hover:!bg-red-50 dark:hover:!bg-red-950/20" onClick={() => deleteConversation(active.id)}>
                  <Trash2 size={16}/> Delete conversation
                </button>
              </div>

              <div className="mt-6">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Search in chat</div>
                <div className="flex gap-2">
                  <input className="input !py-2" placeholder="Search messages..." value={msgSearch} onChange={e => setMsgSearch(e.target.value)} onKeyDown={e => e.key==='Enter' && doMsgSearch()} />
                  <button className="btn-secondary !px-3" onClick={doMsgSearch}><Search size={15}/></button>
                </div>
                <div className="mt-3 space-y-2">
                  {msgSearchResults.map(m => (
                    <div key={m.id} className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800">
                      <div className="font-medium text-slate-700 dark:text-slate-200">{m.sender_name}</div>
                      <div className="truncate text-slate-500">{m.body}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </aside>
          </>
        )}
      </div>

      {/* Mobile bottom navigation */}
      {showMobileBottomNav && (
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur dark:border-slate-800/80 dark:bg-[#151C2E]/95 lg:hidden">
          <div className="mx-auto grid max-w-xl grid-cols-6 gap-1">
            {navItems.map(item => {
              const activeNav = page === item.id || (item.id === 'settings' && page === 'profile');
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => { navigate(item.path); setMobileShowList(true); }}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[10px] font-medium transition ${activeNav ? 'bg-gradient-to-br from-bora-600 to-violet-500 text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#1B2438]'}`}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {mediaViewer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3 sm:p-4" onClick={() => setMediaViewer(null)}>
          <div className="relative flex max-h-full max-w-full items-center justify-center" onClick={e => e.stopPropagation()}>
            <button onClick={() => setMediaViewer(null)} className="absolute right-2 top-2 z-10 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-black/50 p-2 text-white backdrop-blur hover:bg-black/70" title="Close" aria-label="Close media viewer"><X size={22}/></button>
            {mediaViewer.type === 'image' ? (
              <img src={mediaViewer.url} className="max-h-[85dvh] max-w-full rounded-lg object-contain shadow-2xl" alt="Media" />
            ) : (
              <video src={mediaViewer.url} className="max-h-[85dvh] max-w-full rounded-lg object-contain shadow-2xl" controls autoPlay />
            )}
          </div>
        </div>
      )}

      {/* Incoming call overlay */}
      {callState === 'incoming' && callData && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/95 backdrop-blur-sm p-4">
          <div className="w-full max-w-md text-center">
            <div className="flex justify-end mb-4">
              <button onClick={declineIncomingCall} className="text-slate-400 hover:text-white"><X size={24}/></button>
            </div>
            <div className="flex items-center justify-center mb-6">
              <Avatar src={getAssetUrl(callData.caller_avatar) || null} name={callData.caller_name || 'Unknown'} size="lg" />
            </div>
            <h2 className="mb-1 text-2xl font-bold text-white sm:text-3xl">Incoming {callData.type === 'video' ? 'Video' : 'Voice'} Call</h2>
            <div className="mb-8 text-lg text-slate-300 sm:text-xl">{callData.caller_name || 'Unknown'}</div>
            <div className="flex items-center justify-center gap-6 sm:gap-8">
              <button onClick={declineIncomingCall} className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-700 sm:h-20 sm:w-20" aria-label="Decline call">
                <Phone size={30}/>
              </button>
              <button onClick={acceptIncomingCall} className="flex h-16 w-16 items-center justify-center rounded-full bg-green-600 text-white shadow-lg transition hover:bg-green-700 sm:h-20 sm:w-20" aria-label="Accept call">
                <Phone size={30}/>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active call screen */}
      {callState === 'active' && callData && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950 p-2 sm:p-4">
          <div className="flex h-full max-h-full w-full max-w-2xl flex-col">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 p-4 sm:items-center sm:p-6">
              <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-white sm:text-xl">{callData.caller_name || callData.callee_name || 'Call'}</h2>
                  <div className="flex items-center gap-2 text-sm text-slate-400">
                    <span className={`h-2 w-2 rounded-full ${callState === 'active' ? 'bg-green-500' : 'bg-slate-500'}`} />
                    <span id="call-status">{callData.type === 'video' ? 'Video Call' : 'Voice Call'}</span>
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="font-mono text-xl text-white sm:text-2xl" id="call-duration">{formatDuration(callDuration)}</div>
                  <div className="text-xs text-slate-400 sm:text-sm">Call duration</div>
                </div>
              </div>
              <button onClick={endCall} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-700" title="End call" aria-label="End call">
                <Phone size={22}/>
              </button>
            </div>

            {/* Media area */}
            <div className="relative min-h-[220px] flex-1 bg-black p-2">
              {localStream && (
                <div className="absolute left-2 top-2 z-10 h-20 w-28 overflow-hidden rounded-lg border border-slate-600 bg-gray-800 sm:h-24 sm:w-32">
                  {callData.type === 'video' ? (
                    <video ref={localVideoRef} autoPlay playsInline muted className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-slate-800 text-slate-400">
                      <Phone size={20} className="mb-1"/>
                      <div className="text-[11px]">You</div>
                    </div>
                  )}
                </div>
              )}
              {remoteStream && (
                <div className="absolute right-2 top-2 z-10 h-20 w-28 overflow-hidden rounded-lg border border-slate-600 bg-gray-800 sm:h-24 sm:w-32">
                  {callData.type === 'video' ? (
                    <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-slate-800 text-slate-400">
                      <Phone size={20} className="mb-1"/>
                      <div className="text-[11px]">{callData.caller_name || 'Caller'}</div>
                    </div>
                  )}
                </div>
              )}
              {!localStream && !remoteStream && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500">
                  <Phone size={56} className="mb-4 opacity-50"/>
                  <div className="text-sm">Connecting...</div>
                </div>
              )}
            </div>

            {/* Controls */}
            <div className="p-6 border-t border-slate-800 bg-slate-900">
              <div className="flex items-center justify-center gap-6">
                <button
                  onClick={() => {
                    setIsMuted(!isMuted);
                    if (localStream) {
                      const track = localStream.getAudioTracks()[0];
                      if (track) track.enabled = !isMuted;
                    }
                  }}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition ${isMuted ? 'bg-red-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                  title={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <MicOff size={28}/> : <Mic size={28}/>}
                </button>
                {callData.type === 'video' && (
                  <button
                    onClick={() => {
                      setIsVideoOff(!isVideoOff);
                      if (localStream) {
                        const track = localStream.getVideoTracks()[0];
                        if (track) track.enabled = !isVideoOff;
                      }
                    }}
                    className={`w-14 h-14 rounded-full flex items-center justify-center transition ${isVideoOff ? 'bg-red-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
                    title={isVideoOff ? 'Camera on' : 'Camera off'}
                  >
                    {isVideoOff ? <VideoOff size={28}/> : <Video size={28}/>}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {scannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-3 backdrop-blur-sm sm:p-4" onClick={() => { void closeQrScanner(); }}>
          <div className="card w-full max-w-lg overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800/80">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Scan QR code</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Point your camera at a Chattera friend QR code.</p>
              </div>
              <button className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => { void closeQrScanner(); }} aria-label="Close scanner"><X size={18}/></button>
            </div>
            <div className="p-4">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
                <div id="chattera-qr-reader" className="min-h-[280px] w-full [&_video]:!w-full [&_video]:!h-auto" />
              </div>

              {scannerError && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  {scannerError}
                </div>
              )}

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                {scannerCameras.length > 1 && (
                  <select
                    className="input !min-h-[42px] !py-2"
                    value={scannerCameraId}
                    onChange={e => { const id = e.target.value; setScannerCameraId(id); void startQrScanner(id); }}
                  >
                    {scannerCameras.map(c => <option key={c.id} value={c.id}>{c.label || 'Camera'}</option>)}
                  </select>
                )}
                <div className="flex gap-2 sm:ml-auto">
                  <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={() => { void startQrScanner(scannerCameraId || undefined); }}>Restart camera</button>
                  <button className="btn-secondary !min-h-[40px] !px-3 !py-2 text-xs" onClick={() => { void closeQrScanner(); }}>Close</button>
                </div>
              </div>

              <div className="mt-4 border-t border-slate-200/80 pt-4 dark:border-slate-800/80">
                <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">Manual fallback</label>
                <div className="flex gap-2">
                  <input className="input !py-2" placeholder="Paste QR code or username..." value={qrInput} onChange={e => setQrInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { void (async () => { const u = parseChatteraQr(qrInput) || qrInput.trim().replace(/^@/,''); if (!u) { setScannerError('Enter a valid Chattera username or QR code.'); return; } await closeQrScanner(); await openProfilePreviewByUsername(u); })(); } }} />
                  <button className="btn-primary !px-3 !py-2 text-xs" onClick={() => { void (async () => { const u = parseChatteraQr(qrInput) || qrInput.trim().replace(/^@/,''); if (!u) { setScannerError('Enter a valid Chattera username or QR code.'); return; } await closeQrScanner(); await openProfilePreviewByUsername(u); })(); }}>Find</button>
                </div>
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">If camera scanning isn't available, paste the QR code or type a username.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {qrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" onClick={() => setQrOpen(false)}>
          <div className="card w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">My Chattera QR</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Let a friend scan this to find your profile. No private data is shared.</p>
              </div>
              <button className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setQrOpen(false)}><X size={18}/></button>
            </div>
            <div className="mt-5 flex flex-col items-center">
              <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                {user?.username ? (
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=0&data=${encodeURIComponent(`chattera:user:${user.username}`)}`}
                    alt="Your Chattera QR code"
                    className="h-[220px] w-[220px]"
                  />
                ) : <div className="h-[220px] w-[220px] animate-pulse rounded-xl bg-slate-100" />}
              </div>
              <div className="mt-4 text-center">
                <div className="font-semibold text-slate-900 dark:text-white">{user?.display_name}</div>
                <div className="text-sm text-slate-500">@{user?.username}</div>
              </div>
              <div className="mt-4 w-full rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-[#1B2438] dark:text-slate-300">
                <div className="font-medium text-slate-800 dark:text-slate-100">Manual add code</div>
                <div className="mt-1 break-all font-mono">chattera:user:{user?.username}</div>
              </div>
              <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">If scanning isn't available, ask your friend to search your username.</p>
            </div>
          </div>
        </div>
      )}

      {profilePreview?.user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" onClick={() => setProfilePreview(null)}>
          <div className="card w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Profile</h3>
              <button className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setProfilePreview(null)}><X size={18}/></button>
            </div>
            <div className="mt-4 flex flex-col items-center text-center">
              <Avatar src={getAssetUrl(profilePreview.user.avatar_url)} name={profilePreview.user.display_name || 'User'} size="lg" />
              <div className="mt-3 text-xl font-semibold text-slate-900 dark:text-white">{profilePreview.user.display_name}</div>
              <div className="text-sm text-slate-500">@{profilePreview.user.username}</div>
              {profilePreview.user.status_message && <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">{profilePreview.user.status_message}</div>}
              {profilePreview.user.bio && <p className="mt-3 max-w-sm text-sm text-slate-500 dark:text-slate-400">{profilePreview.user.bio}</p>}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              {profilePreview.relationship === 'self' && <span className="text-sm text-slate-500">This is you.</span>}
              {profilePreview.relationship === 'friends' && (
                <>
                  <button className="btn-primary" onClick={() => { startDirect(profilePreview.user.id); setProfilePreview(null); }}><MessageCircle size={16}/> Message</button>
                  <button className="btn-secondary" onClick={() => { removeFriend(profilePreview.user.id); }}>Remove friend</button>
                </>
              )}
              {profilePreview.relationship === 'request_sent' && profilePreview.requestId && (
                <button className="btn-secondary" onClick={() => cancelRequest(profilePreview.requestId)}>Cancel request</button>
              )}
              {profilePreview.relationship === 'request_received' && profilePreview.requestId && (
                <>
                  <button className="btn-primary" onClick={() => acceptRequest(profilePreview.requestId)}><Check size={16}/> Accept request</button>
                  <button className="btn-secondary" onClick={() => rejectRequest(profilePreview.requestId)}>Decline</button>
                </>
              )}
              {profilePreview.relationship === 'none' && (
                <button className="btn-primary" onClick={() => sendFriendRequest(profilePreview.user.id)}><UserPlus size={16}/> Add Friend</button>
              )}
              {profilePreview.relationship === 'blocked' && <span className="text-sm text-amber-600">This user is blocked/unavailable.</span>}
              {profilePreview.relationship !== 'self' && profilePreview.relationship !== 'blocked' && (
                <button className="btn-secondary !text-red-600 hover:!bg-red-50 dark:hover:!bg-red-950/20" onClick={() => { blockUser(profilePreview.user.id); setProfilePreview(null); }}><Ban size={16}/> Block</button>
              )}
            </div>
          </div>
        </div>
      )}

      {notice && (
        <div className="fixed bottom-3 left-3 right-3 z-50 flex items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg sm:left-auto sm:right-4 sm:bottom-4 sm:max-w-sm">
          <span className="min-w-0 flex-1">{notice}</span>
          <button onClick={() => setNotice('')} className="inline-flex min-h-[32px] min-w-[32px] shrink-0 items-center justify-center text-slate-300 hover:text-white" aria-label="Dismiss notice"><X size={16}/></button>
        </div>
      )}
    </div>
  );
}

function Avatar({ src, name, size = 'md' }: { src?: string | null; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'lg' ? 'h-20 w-20 text-xl' : size === 'sm' ? 'h-8 w-8 text-xs' : 'h-10 w-10 text-sm';
  const initials = name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase() || 'U';
  if (src) return <img src={src} alt={name} className={`${dims} rounded-full object-cover bg-slate-200`} />;
  return <div className={`${dims} inline-flex items-center justify-center rounded-full bg-gradient-to-br from-bora-400 to-bora-700 font-semibold text-white`}>{initials}</div>;
}

function formatTime(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
