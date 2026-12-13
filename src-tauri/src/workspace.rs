use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Serialize, Deserialize)]
pub struct Prompt {
    pub id: String,
    pub body: String,
    pub filename_hint: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub shared: bool,
    pub in_folder: bool,
}

#[derive(Serialize)]
pub struct RunImage {
    pub image_id: String,
    pub path: String,
}

#[derive(Serialize)]
pub struct Run {
    pub id: String,
    pub prompt: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub image_count: u8,
    pub status: String,
    pub error: Option<String>,
    pub created_at: u64,
    pub images: Vec<RunImage>,
    pub reviews: Vec<SavedReview>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Review {
    pub feedback: String,
    pub revised_prompt: String,
}

#[derive(Serialize)]
pub struct SavedReview {
    pub result_index: u8,
    pub feedback: String,
    pub revised_prompt: String,
}

pub fn valid_size(width: Option<u32>, height: Option<u32>) -> bool {
    matches!(
        (width, height),
        (None, None)
            | (Some(512), Some(512))
            | (Some(1024), Some(1024))
            | (Some(1200), Some(630))
            | (Some(1920), Some(1080))
            | (Some(1080), Some(1920))
    )
}

pub fn validate_prompt(
    body: &str,
    hint: &str,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(), String> {
    if body.trim().is_empty()
        || body.chars().count() > crate::MAX_FREEFORM_CHARS
        || hint.chars().count() > 255
        || !valid_size(width, height)
    {
        return Err("Enter a prompt of up to 500 characters, a filename hint of up to 255 characters, and a valid target size.".into());
    }
    Ok(())
}

pub fn save_prompt(
    db: &mut Connection,
    folder: &str,
    body: &str,
    hint: &str,
    width: Option<u32>,
    height: Option<u32>,
    shared: bool,
) -> Result<(), String> {
    validate_prompt(body, hint, width, height)?;
    let tx = db
        .transaction()
        .map_err(|e| format!("Could not save prompt: {e}"))?;
    let id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO prompts VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, folder, body, hint, width, height, shared],
    )
    .map_err(|e| format!("Could not save prompt: {e}"))?;
    tx.execute(
        "INSERT INTO prompt_folders VALUES (?1, ?2)",
        params![id, folder],
    )
    .map_err(|e| format!("Could not attach prompt to folder: {e}"))?;
    tx.commit()
        .map_err(|e| format!("Could not save prompt: {e}"))
}

pub fn prompts(db: &Connection, folder: &str) -> Result<Vec<Prompt>, String> {
    let mut statement = db
        .prepare(
            "SELECT p.id, p.body, p.filename_hint, p.width, p.height, p.shared,
                EXISTS(SELECT 1 FROM prompt_folders f WHERE f.prompt_id = p.id AND f.folder = ?1)
         FROM prompts p WHERE p.shared = 1 OR EXISTS(
             SELECT 1 FROM prompt_folders f WHERE f.prompt_id = p.id AND f.folder = ?1)
         ORDER BY p.id",
        )
        .map_err(|e| format!("Could not read saved prompts: {e}"))?;
    let rows = statement
        .query_map([folder], |row| {
            Ok(Prompt {
                id: row.get(0)?,
                body: row.get(1)?,
                filename_hint: row.get(2)?,
                width: row.get(3)?,
                height: row.get(4)?,
                shared: row.get(5)?,
                in_folder: row.get(6)?,
            })
        })
        .map_err(|e| format!("Could not read saved prompts: {e}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("Could not read saved prompts: {e}"))
}

pub fn attach_prompt(db: &Connection, folder: &str, id: &str) -> Result<(), String> {
    let changed = db
        .execute(
            "INSERT INTO prompt_folders (prompt_id, folder)
         SELECT id, ?1 FROM prompts WHERE id = ?2 AND shared = 1
         ON CONFLICT(prompt_id, folder) DO NOTHING",
            params![folder, id],
        )
        .map_err(|e| format!("Could not add prompt to folder: {e}"))?;
    if changed == 0 {
        return Err("The shared prompt is unavailable or already belongs to this folder.".into());
    }
    Ok(())
}

pub fn prompt_available(db: &Connection, folder: &str, id: &str) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM prompt_folders WHERE prompt_id = ?1 AND folder = ?2)",
        params![id, folder],
        |row| row.get(0),
    )
    .map_err(|e| format!("Could not check the saved prompt: {e}"))
}

pub fn start_run(
    db: &Connection,
    folder: &str,
    prompt: &str,
    style: &str,
    width: Option<u32>,
    height: Option<u32>,
    count: u8,
    prompt_id: Option<&str>,
) -> Result<String, String> {
    let id = Uuid::new_v4().to_string();
    let created = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| format!("Could not read system clock: {e}"))?
        .as_millis() as u64;
    db.execute(
        "INSERT INTO runs (id, folder, prompt, style, width, height, image_count, prompt_id, status, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'started', ?9)",
        params![id, folder, prompt, style, width, height, count, prompt_id, created],
    ).map_err(|e| format!("Could not start run history: {e}"))?;
    Ok(id)
}

pub fn finish_run(db: &Connection, id: &str, error: Option<&str>) -> Result<(), String> {
    let status = if error.is_some() { "failed" } else { "ready" };
    let changed = db
        .execute(
            "UPDATE runs SET status = ?1, error = ?2 WHERE id = ?3",
            params![status, error, id],
        )
        .map_err(|e| format!("Could not update run history: {e}"))?;
    if changed != 1 {
        return Err("Run history entry not found.".into());
    }
    Ok(())
}

pub fn run_target(
    db: &Connection,
    id: &str,
) -> Result<(String, Option<u32>, Option<u32>, u8), String> {
    db.query_row(
        "SELECT folder, width, height, image_count FROM runs WHERE id = ?1 AND status = 'ready'",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    )
    .optional()
    .map_err(|e| format!("Could not read run: {e}"))?
    .ok_or_else(|| "The run is not available for saving.".into())
}

pub fn review_context(db: &Connection, run_id: &str, index: u8) -> Result<String, String> {
    db.query_row(
        "SELECT prompt FROM runs WHERE id = ?1 AND status = 'ready' AND image_count > ?2",
        params![run_id, index],
        |row| row.get(0),
    )
    .optional()
    .map_err(|e| format!("Could not read review context: {e}"))?
    .ok_or_else(|| "The generated image is unavailable for review.".into())
}

pub fn save_review(
    db: &Connection,
    run_id: &str,
    index: u8,
    review: &Review,
) -> Result<(), String> {
    db.execute(
        "INSERT INTO run_reviews (run_id, result_index, feedback, revised_prompt) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(run_id, result_index) DO UPDATE SET feedback = excluded.feedback, revised_prompt = excluded.revised_prompt",
        params![run_id, index, review.feedback, review.revised_prompt],
    ).map_err(|e| format!("Could not save image review: {e}"))?;
    Ok(())
}

pub fn save_run_image(
    db: &mut Connection,
    run_id: &str,
    index: u8,
    path: &str,
) -> Result<(), String> {
    let tx = db
        .transaction()
        .map_err(|e| format!("Could not save image history: {e}"))?;
    let image_id = Uuid::new_v4().to_string();
    tx.execute(
        "INSERT INTO images (id, path, tags, favorite) VALUES (?1, ?2, '[]', 0)",
        params![image_id, path],
    )
    .map_err(|e| format!("Could not index saved image: {e}"))?;
    tx.execute(
        "INSERT INTO run_images (run_id, result_index, image_id, path) VALUES (?1, ?2, ?3, ?4)",
        params![run_id, index, image_id, path],
    )
    .map_err(|e| format!("Could not save image history: {e}"))?;
    tx.commit()
        .map_err(|e| format!("Could not save image history: {e}"))
}

pub fn result_saved(db: &Connection, run_id: &str, index: u8) -> Result<bool, String> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM run_images WHERE run_id = ?1 AND result_index = ?2)",
        params![run_id, index],
        |row| row.get(0),
    )
    .map_err(|e| format!("Could not check image history: {e}"))
}

pub fn history(db: &Connection, folder: &str) -> Result<Vec<Run>, String> {
    let mut statement = db.prepare(
        "SELECT id, prompt, width, height, image_count, status, error, created_at FROM runs WHERE folder = ?1 ORDER BY created_at DESC, id DESC"
    ).map_err(|e| format!("Could not read run history: {e}"))?;
    let mut runs = statement
        .query_map([folder], |row| {
            Ok(Run {
                id: row.get(0)?,
                prompt: row.get(1)?,
                width: row.get(2)?,
                height: row.get(3)?,
                image_count: row.get(4)?,
                status: row.get(5)?,
                error: row.get(6)?,
                created_at: row.get(7)?,
                images: Vec::new(),
                reviews: Vec::new(),
            })
        })
        .map_err(|e| format!("Could not read run history: {e}"))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| format!("Could not read run history: {e}"))?;
    let mut image_statement = db
        .prepare("SELECT image_id, path FROM run_images WHERE run_id = ?1 ORDER BY result_index")
        .map_err(|e| format!("Could not read generated images: {e}"))?;
    let mut review_statement = db.prepare(
        "SELECT result_index, feedback, revised_prompt FROM run_reviews WHERE run_id = ?1 ORDER BY result_index"
    ).map_err(|e| format!("Could not read image reviews: {e}"))?;
    for run in &mut runs {
        run.images = image_statement
            .query_map([&run.id], |row| {
                Ok(RunImage {
                    image_id: row.get(0)?,
                    path: row.get(1)?,
                })
            })
            .map_err(|e| format!("Could not read generated images: {e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Could not read generated images: {e}"))?;
        run.reviews = review_statement
            .query_map([&run.id], |row| {
                Ok(SavedReview {
                    result_index: row.get(0)?,
                    feedback: row.get(1)?,
                    revised_prompt: row.get(2)?,
                })
            })
            .map_err(|e| format!("Could not read image reviews: {e}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| format!("Could not read image reviews: {e}"))?;
    }
    Ok(runs)
}
