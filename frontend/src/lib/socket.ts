import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function connectSocket(token: string) {
  if (socket) return socket;
  const url = import.meta.env.VITE_API_URL || undefined;
  socket = io(url || '/', {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
  return socket;
}

export function getSocket() {
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function onCallIncoming(handler: (payload: any) => void) {
  socket?.on('call:incoming', handler);
}
export function offCallIncoming(handler?: any) {
  if (handler) socket?.off('call:incoming', handler);
  else socket?.off('call:incoming');
}

export function onCallRinging(handler: (payload: any) => void) {
  socket?.on('call:ringing', handler);
}
export function offCallRinging(handler?: any) {
  if (handler) socket?.off('call:ringing', handler);
  else socket?.off('call:ringing');
}

export function onCallAccepted(handler: (payload: any) => void) {
  socket?.on('call:accepted', handler);
}
export function offCallAccepted(handler?: any) {
  if (handler) socket?.off('call:accepted', handler);
  else socket?.off('call:accepted');
}

export function onCallRejected(handler: (payload: any) => void) {
  socket?.on('call:rejected', handler);
}
export function offCallRejected(handler?: any) {
  if (handler) socket?.off('call:rejected', handler);
  else socket?.off('call:rejected');
}

export function onCallEnded(handler: (payload: any) => void) {
  socket?.on('call:ended', handler);
}
export function offCallEnded(handler?: any) {
  if (handler) socket?.off('call:ended', handler);
  else socket?.off('call:ended');
}

export function onCallMissed(handler: (payload: any) => void) {
  socket?.on('call:missed', handler);
}
export function offCallMissed(handler?: any) {
  if (handler) socket?.off('call:missed', handler);
  else socket?.off('call:missed');
}

export function onCallBusy(handler: (payload: any) => void) {
  socket?.on('call:busy', handler);
}
export function offCallBusy(handler?: any) {
  if (handler) socket?.off('call:busy', handler);
  else socket?.off('call:busy');
}

// WebRTC signaling relay
export function onCallOffer(handler: (payload: any) => void) {
  socket?.on('call:offer', handler);
}
export function offCallOffer(handler?: any) {
  if (handler) socket?.off('call:offer', handler);
  else socket?.off('call:offer');
}

export function onCallAnswer(handler: (payload: any) => void) {
  socket?.on('call:answer', handler);
}
export function offCallAnswer(handler?: any) {
  if (handler) socket?.off('call:answer', handler);
  else socket?.off('call:answer');
}

export function onCallIceCandidate(handler: (payload: any) => void) {
  socket?.on('call:ice-candidate', handler);
}
export function offCallIceCandidate(handler?: any) {
  if (handler) socket?.off('call:ice-candidate', handler);
  else socket?.off('call:ice-candidate');
}

export function emitCallOffer(callId: string, sdp: string, to: string) {
  socket?.emit('call:offer', { callId, sdp, to });
}
export function emitCallAnswer(callId: string, sdp: string, to: string) {
  socket?.emit('call:answer', { callId, sdp, to });
}
export function emitCallIceCandidate(callId: string, candidate: string, to: string) {
  socket?.emit('call:ice-candidate', { callId, candidate, to });
}
