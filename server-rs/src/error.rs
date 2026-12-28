use std::fmt;
use std::io;
use std::net::AddrParseError;
use std::path::PathBuf;

/// Structured startup and asset-loading error type for the SSR server.
#[derive(Debug)]
pub enum ServerError {
    Io {
        context: String,
        source: io::Error,
    },
    ManifestParse {
        path: PathBuf,
        source: serde_json::Error,
    },
    UnsupportedManifestVersion {
        found: u32,
        expected: u32,
    },
    MissingAssetDir(PathBuf),
    InvalidBindAddr {
        raw: String,
        source: AddrParseError,
    },
}

impl ServerError {
    pub fn io(context: impl Into<String>, source: io::Error) -> Self {
        Self::Io {
            context: context.into(),
            source,
        }
    }
}

impl fmt::Display for ServerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io { context, source } => write!(f, "{context}: {source}"),
            Self::ManifestParse { path, source } => {
                write!(
                    f,
                    "failed to parse manifest at {}: {source}",
                    path.display()
                )
            }
            Self::UnsupportedManifestVersion { found, expected } => write!(
                f,
                "unsupported manifest schema version {found} (expected {expected})"
            ),
            Self::MissingAssetDir(path) => {
                write!(f, "client asset directory not found: {}", path.display())
            }
            Self::InvalidBindAddr { raw, source } => {
                write!(f, "invalid bind address '{raw}': {source}")
            }
        }
    }
}

impl std::error::Error for ServerError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io { source, .. } => Some(source),
            Self::ManifestParse { source, .. } => Some(source),
            Self::InvalidBindAddr { source, .. } => Some(source),
            Self::UnsupportedManifestVersion { .. } | Self::MissingAssetDir(_) => None,
        }
    }
}
