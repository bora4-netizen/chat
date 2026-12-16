-- BORA Messenger call history schema

CREATE TABLE IF NOT EXISTS calls (
  id CHAR(36) PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  caller_id CHAR(36) NOT NULL,
  callee_id CHAR(36) NOT NULL,
  type ENUM('voice','video') NOT NULL DEFAULT 'voice',
  status ENUM('ringing','answered','missed','rejected','ended','busy') NOT NULL DEFAULT 'ringing',
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  answered_at DATETIME NULL,
  ended_at DATETIME NULL,
  duration_seconds INT NOT NULL DEFAULT 0,
  INDEX idx_calls_conversation (conversation_id),
  INDEX idx_calls_caller (caller_id),
  INDEX idx_calls_callee (callee_id),
  CONSTRAINT fk_calls_conversation FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_calls_caller FOREIGN KEY (caller_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_calls_callee FOREIGN KEY (callee_id) REFERENCES users(id) ON DELETE CASCADE
);
