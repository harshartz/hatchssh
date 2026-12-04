use std::fs;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// Entry returned when browsing the local filesystem pane in SFTP Manager.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    pub modified_at: Option<String>,
    pub permissions: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalDirectoryListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<LocalFileEntry>,
}

/// Resolve the user's home directory, falling back to `/` if unset.
pub fn default_home_dir() -> String {
    std::env::var("HOME")
        .ok()
        .filter(|p| !p.trim().is_empty())
        .unwrap_or_else(|| "/".to_string())
}

/// List entries inside a local directory, sorted with folders first.
pub fn list_local_directory(path: &str, include_hidden: bool) -> AppResult<LocalDirectoryListing> {
    let target = if path.trim().is_empty() {
        PathBuf::from(default_home_dir())
    } else {
        PathBuf::from(path)
    };

    let canonical = fs::canonicalize(&target).map_err(|e| {
        AppError::Validation(format!("Cannot open directory {}: {e}", target.display()))
    })?;

    if !canonical.is_dir() {
        return Err(AppError::Validation(format!(
            "{} is not a directory",
            canonical.display()
        )));
    }

    let mut entries = Vec::new();
    for item in fs::read_dir(&canonical)? {
        let entry = match item {
            Ok(e) => e,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().to_string();
        if !include_hidden && name.starts_with('.') {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let sym_meta = fs::symlink_metadata(entry.path()).ok();
        let is_symlink = sym_meta
            .as_ref()
            .map(|m| m.file_type().is_symlink())
            .unwrap_or(false);
        let modified_at = meta
            .modified()
            .ok()
            .map(|t| DateTime::<Utc>::from(t).to_rfc3339());
        let permissions = format_permissions(&meta);

        entries.push(LocalFileEntry {
            name,
            path: entry.path().to_string_lossy().to_string(),
            is_dir: meta.is_dir(),
            is_symlink,
            size: if meta.is_dir() { 0 } else { meta.len() },
            modified_at,
            permissions,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let parent_path = canonical
        .parent()
        .map(|p| p.to_string_lossy().to_string());

    Ok(LocalDirectoryListing {
        current_path: canonical.to_string_lossy().to_string(),
        parent_path,
        entries,
    })
}

/// Create a new directory under `parent_path` without traversing outside it via `..`.
pub fn create_local_directory(parent_path: &str, folder_name: &str) -> AppResult<LocalFileEntry> {
    let clean = folder_name.trim();
    if clean.is_empty() || clean.contains('/') || clean == "." || clean == ".." {
        return Err(AppError::Validation(
            "Folder name must be a valid single path segment".into(),
        ));
    }
    let full = Path::new(parent_path).join(clean);
    fs::create_dir(&full)?;
    let meta = fs::metadata(&full)?;
    Ok(LocalFileEntry {
        name: clean.to_string(),
        path: full.to_string_lossy().to_string(),
        is_dir: true,
        is_symlink: false,
        size: 0,
        modified_at: meta
            .modified()
            .ok()
            .map(|t| DateTime::<Utc>::from(t).to_rfc3339()),
        permissions: format_permissions(&meta),
    })
}

/// Rename a file or folder within its parent directory.
pub fn rename_local_entry(old_path: &str, new_name: &str) -> AppResult<String> {
    let clean = new_name.trim();
    if clean.is_empty() || clean.contains('/') || clean == "." || clean == ".." {
        return Err(AppError::Validation(
            "New name must be a valid single path segment".into(),
        ));
    }
    let src = Path::new(old_path);
    let parent = src.parent().ok_or_else(|| {
        AppError::Validation("Cannot rename root or path without parent directory".into())
    })?;
    let dst = parent.join(clean);
    fs::rename(src, &dst)?;
    Ok(dst.to_string_lossy().to_string())
}

/// Delete a local file or empty/recursive directory.
pub fn delete_local_entry(path: &str) -> AppResult<()> {
    let target = Path::new(path);
    if !target.exists() {
        return Err(AppError::NotFound(format!("Path does not exist: {path}")));
    }
    if target.is_dir() {
        fs::remove_dir_all(target)?;
    } else {
        fs::remove_file(target)?;
    }
    Ok(())
}

fn format_permissions(meta: &fs::Metadata) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        format!("{:o}", meta.permissions().mode() & 0o777)
    }
    #[cfg(not(unix))]
    {
        if meta.permissions().readonly() {
            "444".to_string()
        } else {
            "644".to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn lists_creates_renames_and_deletes_local_entries() {
        let root = std::env::temp_dir().join(format!("nexssh-fs-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let root_str = root.to_string_lossy().to_string();

        let created = create_local_directory(&root_str, "releases").unwrap();
        assert!(created.is_dir);

        fs::write(root.join(".hidden"), b"x").unwrap();
        fs::write(root.join("notes.txt"), b"hello").unwrap();

        let listing_visible = list_local_directory(&root_str, false).unwrap();
        assert_eq!(listing_visible.entries.len(), 2);
        assert_eq!(listing_visible.entries[0].name, "releases");
        assert_eq!(listing_visible.entries[1].name, "notes.txt");

        let listing_all = list_local_directory(&root_str, true).unwrap();
        assert_eq!(listing_all.entries.len(), 3);

        let renamed = rename_local_entry(&created.path, "releases-v2").unwrap();
        assert!(Path::new(&renamed).exists());

        delete_local_entry(&renamed).unwrap();
        assert!(!Path::new(&renamed).exists());

        let _ = fs::remove_dir_all(&root);
    }
}
