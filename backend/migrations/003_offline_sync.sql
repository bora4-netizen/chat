-- Offline sync support: client-generated id for idempotent message creation
ALTER TABLE messages ADD COLUMN client_id VARCHAR(64) NULL;
CREATE UNIQUE INDEX uniq_messages_sender_client ON messages (sender_id, client_id);
