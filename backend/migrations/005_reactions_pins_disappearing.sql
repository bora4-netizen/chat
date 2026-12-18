-- Message reactions (one reaction per user per message; can be changed)
CREATE TABLE IF NOT EXISTS message_reactions (
  id CHAR(36) PRIMARY KEY,
  message_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  emoji VARCHAR(32) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_message_reaction_user (message_id, user_id),
  INDEX idx_message_reactions_message (message_id),
  CONSTRAINT fk_message_reactions_message FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_message_reactions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Pinned messages
CREATE TABLE IF NOT EXISTS message_pins (
  id CHAR(36) PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  message_id CHAR(36) NOT NULL,
  pinned_by CHAR(36) NOT NULL,
  pinned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_message_pin (conversation_id, message_id),
  INDEX idx_message_pins_conversation (conversation_id, pinned_at),
  CONSTRAINT fk_message_pins_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_message_pins_message FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_message_pins_user FOREIGN KEY (pinned_by) REFERENCES users(id) ON DELETE CASCADE
);

-- Disappearing messages (conversation-level setting + message expiry)
ALTER TABLE conversations ADD COLUMN disappearing_seconds INT NULL;
ALTER TABLE messages ADD COLUMN expires_at DATETIME NULL;
CREATE INDEX idx_messages_expires_at ON messages (expires_at);
