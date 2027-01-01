use std::fmt;

/// Stable error codes shared with the Chrome extension protocol.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ErrorCode {
    Auth,
    Quota,
    Network,
    Config,
    Model,
    Format,
    Aborted,
    Protocol,
    Busy,
    NoLang,
    ModelUnavailable,
    /// The provider account has no funds/credits left (HTTP 402, or a 429
    /// with an insufficient_quota / credit_balance_exhausted / billing body).
    /// Retrying cannot fix it; the user must top up or change the billing plan.
    Balance,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::Auth => "AUTH",
            ErrorCode::Quota => "QUOTA",
            ErrorCode::Network => "NETWORK",
            ErrorCode::Config => "CONFIG",
            ErrorCode::Model => "MODEL",
            ErrorCode::Format => "FORMAT",
            ErrorCode::Aborted => "ABORTED",
            ErrorCode::Protocol => "PROTOCOL",
            ErrorCode::Busy => "BUSY",
            ErrorCode::NoLang => "NO_LANG",
            ErrorCode::ModelUnavailable => "MODEL",
            ErrorCode::Balance => "BALANCE",
        }
    }

    pub fn from_status(status: u16) -> Self {
        match status {
            401 | 403 => ErrorCode::Auth,
            402 => ErrorCode::Balance,
            404 => ErrorCode::Model,
            429 => ErrorCode::Quota,
            400 | 413 | 415 | 422 => ErrorCode::Config,
            _ => ErrorCode::Network,
        }
    }

    pub fn is_rotatable(self) -> bool {
        matches!(
            self,
            ErrorCode::Quota | ErrorCode::Auth | ErrorCode::Network
        )
    }
}

impl fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, thiserror::Error)]
#[error("{code}")]
pub struct ConnectorError {
    pub code: ErrorCode,
}

impl ConnectorError {
    pub fn new(code: ErrorCode) -> Self {
        Self { code }
    }
}

pub type Result<T> = std::result::Result<T, ConnectorError>;
