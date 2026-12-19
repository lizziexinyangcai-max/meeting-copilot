export const knowledgeSchema = `
  BEGIN;
  CREATE TABLE knowledge_settings(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, automatic INTEGER NOT NULL);
  INSERT INTO knowledge_settings VALUES(1,1,1);
  CREATE TABLE knowledge_folders(id TEXT PRIMARY KEY, path TEXT UNIQUE NOT NULL, exclusions TEXT NOT NULL DEFAULT '[]',
    scanned_at TEXT, error TEXT);
  CREATE TABLE materials(
    id TEXT PRIMARY KEY, folder_id TEXT REFERENCES knowledge_folders(id) ON DELETE CASCADE,
    meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, path TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
    size INTEGER NOT NULL, mtime REAL NOT NULL, hash TEXT NOT NULL, version INTEGER NOT NULL, created_at TEXT NOT NULL,
    problem TEXT, notes TEXT NOT NULL DEFAULT '', included INTEGER NOT NULL DEFAULT 1, original BLOB,
    CHECK ((folder_id IS NULL) <> (meeting_id IS NULL)), UNIQUE(folder_id,path), UNIQUE(meeting_id,name,hash));
  CREATE INDEX materials_meeting ON materials(meeting_id);
  CREATE TABLE material_chunks(
    key INTEGER PRIMARY KEY, material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE, location TEXT NOT NULL, content TEXT NOT NULL);
  CREATE INDEX material_chunks_file ON material_chunks(material_id);
  CREATE VIRTUAL TABLE material_fts USING fts5(content, tokenize='trigram');
  CREATE TRIGGER material_chunk_add AFTER INSERT ON material_chunks BEGIN
    INSERT INTO material_fts(rowid,content) VALUES(new.key,new.content);
  END;
  CREATE TRIGGER material_chunk_remove AFTER DELETE ON material_chunks BEGIN
    DELETE FROM material_fts WHERE rowid=old.key;
  END;
  CREATE TABLE material_scopes(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
    mode TEXT NOT NULL, folder_ids TEXT NOT NULL, locked INTEGER NOT NULL);
  CREATE TABLE material_briefs(meeting_id TEXT PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE, data TEXT NOT NULL);
  PRAGMA user_version=3;
  COMMIT;`

export const agentSchema = `
  BEGIN;
  CREATE TABLE agent_policies(scope TEXT NOT NULL,key TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(scope,key));
  CREATE TRIGGER agent_policy_delete AFTER DELETE ON meetings BEGIN
    DELETE FROM agent_policies WHERE scope='meeting' AND key=old.id;
  END;
  PRAGMA user_version=4;
  COMMIT;`

export const modelSchema = `
  BEGIN;
  CREATE TABLE model_profiles(id TEXT PRIMARY KEY,data TEXT NOT NULL);
  CREATE TABLE model_routes(task TEXT PRIMARY KEY,profile TEXT REFERENCES model_profiles(id) ON DELETE CASCADE);
  CREATE TABLE model_usage(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE,profile TEXT NOT NULL,count INTEGER NOT NULL,
    PRIMARY KEY(meeting_id,profile));
  PRAGMA user_version=5;
  COMMIT;`

export const visionSchema = `
  BEGIN;
  CREATE TABLE material_vision(id TEXT PRIMARY KEY REFERENCES materials(id) ON DELETE CASCADE,data TEXT NOT NULL);
  PRAGMA user_version=6;
  COMMIT;`

export const connectorSchema = `
  BEGIN;
  CREATE TABLE feishu_settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
  CREATE TABLE feishu_sync(meeting_id TEXT REFERENCES meetings(id) ON DELETE CASCADE, version_id TEXT NOT NULL,
    document TEXT NOT NULL,status TEXT NOT NULL, PRIMARY KEY(meeting_id,version_id));
  PRAGMA user_version=7;
  COMMIT;`
