use crate::{ImageInfo, ImageNotes, Library, ScannedImage};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::{fs, path::Path};
use uuid::Uuid;

const SCHEMA_VERSION: u32 = 6;

pub fn open(directory: &Path) -> Result<Connection, String> {
    fs::create_dir_all(directory).map_err(|e| format!("Could not create app data folder: {e}"))?;
    let mut db = Connection::open(directory.join("library.sqlite3"))
        .map_err(|e| format!("Could not open library database: {e}"))?;
    db.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(|e| format!("Could not configure library database: {e}"))?;
    let version: u32 = db
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|e| format!("Could not read database version: {e}"))?;
    if version > SCHEMA_VERSION {
        return Err("This library was created by a newer version of Asset Rich.".into());
    }
    if version < SCHEMA_VERSION {
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|e| format!("Could not start library migration: {e}"))?;
        let current: u32 = tx
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|e| format!("Could not read database version: {e}"))?;
        if current > SCHEMA_VERSION {
            return Err("This library was created by a newer version of Asset Rich.".into());
        }
        if current == 0 {
            let legacy = match fs::read(directory.join("library.json")) {
                Ok(data) => Some(serde_json::from_slice::<Library>(&data).map_err(|e| {
                    format!(
                        "Could not migrate library.json; the original file was not changed: {e}"
                    )
                })?),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                Err(e) => return Err(format!("Could not read existing library.json: {e}")),
            };
            tx.execute_batch(
                "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 CREATE TABLE image_notes (
                     path TEXT PRIMARY KEY,
                     tags TEXT NOT NULL,
                     favorite INTEGER NOT NULL CHECK (favorite IN (0, 1))
                 );
                 CREATE TABLE thumbnails (
                     path TEXT PRIMARY KEY,
                     size INTEGER NOT NULL,
                     modified TEXT NOT NULL,
                     data BLOB NOT NULL
                 );",
            )
            .map_err(|e| format!("Could not initialize library database: {e}"))?;
            if let Some(legacy) = legacy {
                if let Some(folder) = legacy.folder {
                    set_setting(&tx, "folder", &folder.to_string_lossy())?;
                }
                set_setting(&tx, "style_guide", &legacy.style_guide)?;
                for (path, notes) in legacy.images {
                    let tags = serde_json::to_string(&notes.tags).map_err(|e| e.to_string())?;
                    tx.execute(
                        "INSERT INTO image_notes (path, tags, favorite) VALUES (?1, ?2, ?3)",
                        params![path, tags, notes.favorite],
                    )
                    .map_err(|e| format!("Could not migrate image details: {e}"))?;
                }
            }
        }
        if current <= 1 {
            tx.execute_batch(
                "CREATE TABLE images (
                     id TEXT NOT NULL PRIMARY KEY,
                     path TEXT NOT NULL UNIQUE,
                     tags TEXT NOT NULL,
                     favorite INTEGER NOT NULL CHECK (favorite IN (0, 1))
                 ) WITHOUT ROWID;
                 CREATE INDEX images_favorite ON images(favorite);",
            )
            .map_err(|e| format!("Could not initialize image IDs: {e}"))?;
            {
                let mut old = tx
                    .prepare("SELECT path, tags, favorite FROM image_notes")
                    .map_err(|e| format!("Could not read existing image details: {e}"))?;
                let mut rows = old
                    .query([])
                    .map_err(|e| format!("Could not read existing image details: {e}"))?;
                let mut insert = tx
                    .prepare(
                        "INSERT INTO images (id, path, tags, favorite) VALUES (?1, ?2, ?3, ?4)",
                    )
                    .map_err(|e| format!("Could not migrate image details: {e}"))?;
                while let Some(row) = rows
                    .next()
                    .map_err(|e| format!("Could not read existing image details: {e}"))?
                {
                    let path: String = row.get(0).map_err(|e| e.to_string())?;
                    let tags: String = row.get(1).map_err(|e| e.to_string())?;
                    let favorite: bool = row.get(2).map_err(|e| e.to_string())?;
                    insert
                        .execute(params![Uuid::new_v4().to_string(), path, tags, favorite])
                        .map_err(|e| format!("Could not migrate image details: {e}"))?;
                }
            }
            tx.execute_batch("DROP TABLE image_notes;")
                .map_err(|e| format!("Could not finish image migration: {e}"))?;
        }
        if current <= 2 {
            tx.execute_batch(
                "CREATE TABLE prompts (
                     id TEXT NOT NULL PRIMARY KEY, folder TEXT NOT NULL, body TEXT NOT NULL,
                     filename_hint TEXT NOT NULL, width INTEGER, height INTEGER,
                     shared INTEGER NOT NULL CHECK (shared IN (0, 1))
                 ) WITHOUT ROWID;
                 CREATE TABLE prompt_folders (
                     prompt_id TEXT NOT NULL, folder TEXT NOT NULL,
                     PRIMARY KEY (prompt_id, folder)
                 ) WITHOUT ROWID;
                 CREATE TABLE runs (
                     id TEXT NOT NULL PRIMARY KEY, folder TEXT NOT NULL, prompt TEXT NOT NULL,
                     style TEXT NOT NULL, width INTEGER, height INTEGER, image_count INTEGER NOT NULL,
                     prompt_id TEXT, status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL
                 ) WITHOUT ROWID;
                 CREATE INDEX runs_folder ON runs(folder, created_at);
                 CREATE TABLE run_images (
                     run_id TEXT NOT NULL, result_index INTEGER NOT NULL, image_id TEXT NOT NULL,
                     path TEXT NOT NULL, PRIMARY KEY (run_id, result_index)
                 ) WITHOUT ROWID;",
            ).map_err(|e| format!("Could not initialize prompt history: {e}"))?;
        }
        if current <= 3 {
            tx.execute_batch(
                "CREATE TABLE run_reviews (
                     run_id TEXT NOT NULL, result_index INTEGER NOT NULL,
                     feedback TEXT NOT NULL, revised_prompt TEXT NOT NULL,
                     PRIMARY KEY (run_id, result_index)
                 ) WITHOUT ROWID;",
            )
            .map_err(|e| format!("Could not initialize image reviews: {e}"))?;
        }
        if current <= 4 {
            let prompt_folders_exists: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'prompt_folders')",
                    [],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Could not inspect prompt folders: {e}"))?;
            if !prompt_folders_exists {
                tx.execute_batch(
                    "CREATE TABLE prompt_folders (
                         prompt_id TEXT NOT NULL, folder TEXT NOT NULL,
                         PRIMARY KEY (prompt_id, folder)
                     ) WITHOUT ROWID;
                     INSERT INTO prompt_folders (prompt_id, folder)
                     SELECT id, folder FROM prompts;",
                )
                .map_err(|e| format!("Could not restore prompt folders: {e}"))?;
            }
        }
        if current <= 5 {
            let has_prompt_id: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM pragma_table_info('runs') WHERE name = 'prompt_id')",
                    [],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Could not inspect run history: {e}"))?;
            if !has_prompt_id {
                tx.execute_batch("ALTER TABLE runs ADD COLUMN prompt_id TEXT;")
                    .map_err(|e| format!("Could not upgrade run history: {e}"))?;
            }
            let has_result_index: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM pragma_table_info('run_images') WHERE name = 'result_index')",
                    [],
                    |row| row.get(0),
                )
                .map_err(|e| format!("Could not inspect generated image history: {e}"))?;
            if !has_result_index {
                tx.execute_batch(
                    "ALTER TABLE run_images ADD COLUMN result_index INTEGER;
                     CREATE UNIQUE INDEX run_images_result_index ON run_images(run_id, result_index);",
                )
                .map_err(|e| format!("Could not upgrade generated image history: {e}"))?;
            }
        }
        if current < SCHEMA_VERSION {
            tx.pragma_update(None, "user_version", SCHEMA_VERSION)
                .map_err(|e| format!("Could not finish library migration: {e}"))?;
        }
        tx.commit()
            .map_err(|e| format!("Could not save library migration: {e}"))?;
    }
    Ok(db)
}

pub fn get_setting(db: &Connection, key: &str) -> Result<Option<String>, String> {
    db.query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| {
        row.get(0)
    })
    .optional()
    .map_err(|e| format!("Could not read library settings: {e}"))
}

pub fn set_setting(db: &Connection, key: &str, value: &str) -> Result<(), String> {
    db.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| format!("Could not save library settings: {e}"))?;
    Ok(())
}

pub fn put_notes(db: &Connection, id: &str, path: &str, notes: &ImageNotes) -> Result<(), String> {
    let tags = serde_json::to_string(&notes.tags).map_err(|e| e.to_string())?;
    let updated = db
        .execute(
            "UPDATE images SET tags = ?1, favorite = ?2 WHERE id = ?3 AND path = ?4",
            params![tags, notes.favorite, id, path],
        )
        .map_err(|e| format!("Could not save image details: {e}"))?;
    if updated != 1 {
        return Err("The image is no longer indexed at this path. Refresh the library.".into());
    }
    Ok(())
}

pub fn index_images(
    db: &mut Connection,
    scanned: Vec<ScannedImage>,
) -> Result<Vec<ImageInfo>, String> {
    let tx = db
        .transaction()
        .map_err(|e| format!("Could not index images: {e}"))?;
    let mut images = Vec::with_capacity(scanned.len());
    {
        let mut insert = tx
            .prepare(
                "INSERT INTO images (id, path, tags, favorite) VALUES (?1, ?2, '[]', 0)
             ON CONFLICT(path) DO NOTHING",
            )
            .map_err(|e| format!("Could not index images: {e}"))?;
        let mut lookup = tx
            .prepare("SELECT id, tags, favorite FROM images WHERE path = ?1")
            .map_err(|e| format!("Could not read image details: {e}"))?;
        for image in scanned {
            insert
                .execute(params![Uuid::new_v4().to_string(), &image.path])
                .map_err(|e| format!("Could not index image {}: {e}", image.path))?;
            let (id, tags, favorite): (String, String, bool) = lookup
                .query_row([&image.path], |row| {
                    Ok((row.get(0)?, row.get(1)?, row.get(2)?))
                })
                .map_err(|e| format!("Could not read image details for {}: {e}", image.path))?;
            let tags = serde_json::from_str(&tags)
                .map_err(|e| format!("Invalid saved tags for {}: {e}", image.path))?;
            images.push(ImageInfo {
                id,
                path: image.path,
                name: image.name,
                created: image.created,
                tags,
                favorite,
            });
        }
    }
    tx.commit()
        .map_err(|e| format!("Could not save indexed images: {e}"))?;
    Ok(images)
}

pub fn cached_thumbnail(
    db: &Connection,
    path: &str,
    size: u64,
    modified: &str,
) -> Result<Option<Vec<u8>>, String> {
    db.query_row(
        "SELECT data FROM thumbnails WHERE path = ?1 AND size = ?2 AND modified = ?3",
        params![path, size, modified],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("Could not read thumbnail cache: {e}"))
}

pub fn put_thumbnail(
    db: &Connection,
    path: &str,
    size: u64,
    modified: &str,
    data: &[u8],
) -> Result<(), String> {
    db.execute(
        "INSERT INTO thumbnails (path, size, modified, data) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(path) DO UPDATE SET size = excluded.size, modified = excluded.modified, data = excluded.data",
        params![path, size, modified, data],
    ).map_err(|e| format!("Could not save thumbnail cache: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace;

    #[test]
    fn repairs_v4_missing_prompt_folders_without_losing_prompts() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = open(temp.path()).unwrap();
        set_setting(&db, "language", "ja").unwrap();
        workspace::save_prompt(&mut db, "/a", "kept", "cover", Some(512), Some(512), true).unwrap();
        let id = workspace::prompts(&db, "/a").unwrap()[0].id.clone();
        workspace::attach_prompt(&db, "/b", &id).unwrap();
        db.execute_batch("DROP TABLE prompt_folders; PRAGMA user_version = 4;")
            .unwrap();
        drop(db);

        let db = open(temp.path()).unwrap();
        let version: u32 = db
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, SCHEMA_VERSION);
        let prompt = workspace::prompts(&db, "/a").unwrap().remove(0);
        assert_eq!(prompt.id, id);
        assert_eq!(prompt.body, "kept");
        assert_eq!(prompt.filename_hint, "cover");
        assert!(prompt.shared && prompt.in_folder);
        assert_eq!(get_setting(&db, "language").unwrap().as_deref(), Some("ja"));
        assert!(!workspace::prompt_available(&db, "/b", &id).unwrap());
        drop(db);

        let db = open(temp.path()).unwrap();
        assert!(workspace::prompt_available(&db, "/a", &id).unwrap());
    }

    #[test]
    fn preserves_existing_v4_prompt_folder_associations() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = open(temp.path()).unwrap();
        workspace::save_prompt(&mut db, "/a", "shared", "", None, None, true).unwrap();
        let id = workspace::prompts(&db, "/a").unwrap()[0].id.clone();
        workspace::attach_prompt(&db, "/b", &id).unwrap();
        db.pragma_update(None, "user_version", 4).unwrap();
        drop(db);

        let db = open(temp.path()).unwrap();
        assert!(workspace::prompt_available(&db, "/a", &id).unwrap());
        assert!(workspace::prompt_available(&db, "/b", &id).unwrap());
    }

    #[test]
    fn failed_prompt_folder_repair_rolls_back() {
        let temp = tempfile::tempdir().unwrap();
        let db = open(temp.path()).unwrap();
        db.execute_batch("DROP TABLE prompt_folders; DROP TABLE prompts; PRAGMA user_version = 4;")
            .unwrap();
        drop(db);

        assert!(open(temp.path()).is_err());
        let db = Connection::open(temp.path().join("library.sqlite3")).unwrap();
        let version: u32 = db
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(version, 4);
        let table_exists: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'prompt_folders')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!table_exists);
    }

    #[test]
    fn upgrades_legacy_run_tables_without_losing_history() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = open(temp.path()).unwrap();
        workspace::save_prompt(&mut db, "/a", "saved prompt", "", None, None, false).unwrap();
        let prompt_id = workspace::prompts(&db, "/a").unwrap()[0].id.clone();
        let run_id =
            workspace::start_run(&db, "/a", "saved request", "", None, None, 5, None).unwrap();
        workspace::finish_run(&db, &run_id, None).unwrap();
        workspace::save_run_image(&mut db, &run_id, 0, "/a/one.png").unwrap();
        workspace::save_run_image(&mut db, &run_id, 1, "/a/two.png").unwrap();
        db.execute_batch(
            "ALTER TABLE runs DROP COLUMN prompt_id;
             ALTER TABLE run_images RENAME TO newer_run_images;
             CREATE TABLE run_images (
                 run_id TEXT NOT NULL, image_id TEXT NOT NULL, path TEXT NOT NULL,
                 PRIMARY KEY (run_id, image_id)
             ) WITHOUT ROWID;
             INSERT INTO run_images (run_id, image_id, path)
                 SELECT run_id, image_id, path FROM newer_run_images;
             DROP TABLE newer_run_images;
             PRAGMA user_version = 5;",
        )
        .unwrap();
        drop(db);

        let mut db = open(temp.path()).unwrap();
        let history = workspace::history(&db, "/a").unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].prompt, "saved request");
        assert_eq!(history[0].images.len(), 2);
        let mut paths: Vec<_> = history[0]
            .images
            .iter()
            .map(|image| image.path.as_str())
            .collect();
        paths.sort_unstable();
        assert_eq!(paths, ["/a/one.png", "/a/two.png"]);
        let unknown: u32 = db
            .query_row(
                "SELECT COUNT(*) FROM run_images WHERE result_index IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(unknown, 2);
        workspace::start_run(&db, "/a", "new", "", None, None, 1, Some(&prompt_id)).unwrap();
        workspace::save_run_image(&mut db, &run_id, 2, "/a/three.png").unwrap();
        assert!(workspace::result_saved(&db, &run_id, 2).unwrap());
        assert!(workspace::save_run_image(&mut db, &run_id, 2, "/a/duplicate.png").is_err());
        drop(db);
        let history = workspace::history(&open(temp.path()).unwrap(), "/a").unwrap();
        assert_eq!(
            history
                .iter()
                .find(|run| run.id == run_id)
                .unwrap()
                .images
                .len(),
            3
        );
    }

    #[test]
    fn failed_run_table_repair_rolls_back_all_changes() {
        let temp = tempfile::tempdir().unwrap();
        let db = open(temp.path()).unwrap();
        db.execute_batch(
            "ALTER TABLE runs DROP COLUMN prompt_id;
             DROP TABLE run_images;
             PRAGMA user_version = 5;",
        )
        .unwrap();
        drop(db);

        assert!(open(temp.path()).is_err());
        let db = Connection::open(temp.path().join("library.sqlite3")).unwrap();
        let version: u32 = db
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        let prompt_id_exists: bool = db
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('runs') WHERE name = 'prompt_id')",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, 5);
        assert!(!prompt_id_exists);
    }

    #[test]
    fn upgrades_combined_legacy_v4_schema() {
        let temp = tempfile::tempdir().unwrap();
        let mut db = open(temp.path()).unwrap();
        workspace::save_prompt(&mut db, "/a", "saved", "", None, None, false).unwrap();
        let prompt_id = workspace::prompts(&db, "/a").unwrap()[0].id.clone();
        db.execute_batch(
            "DROP TABLE prompt_folders;
             ALTER TABLE runs DROP COLUMN prompt_id;
             DROP TABLE run_images;
             CREATE TABLE run_images (
                 run_id TEXT NOT NULL, image_id TEXT NOT NULL, path TEXT NOT NULL,
                 PRIMARY KEY (run_id, image_id)
             ) WITHOUT ROWID;
             PRAGMA user_version = 4;",
        )
        .unwrap();
        drop(db);

        let mut db = open(temp.path()).unwrap();
        assert!(workspace::prompt_available(&db, "/a", &prompt_id).unwrap());
        let run_id =
            workspace::start_run(&db, "/a", "new", "", None, None, 1, Some(&prompt_id)).unwrap();
        workspace::finish_run(&db, &run_id, None).unwrap();
        workspace::save_run_image(&mut db, &run_id, 0, "/a/new.png").unwrap();
        assert_eq!(workspace::history(&db, "/a").unwrap()[0].images.len(), 1);
    }
}
