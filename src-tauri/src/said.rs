//! Sentences for the user. The Rust part and the scripts send the name of a text in src/texts/en.ts and its values, and the
//! screen makes the sentence in the language of the user. See `heard` in src/said.ts.
//!
//! What another program says goes in as a value, as it is.

/// `said!("said.nameTooLong")` or `said!("said.programOnPort", port = 80)`.
#[macro_export]
macro_rules! said {
    ($name:literal) => { concat!("\u{e}", $name, "\u{f}") };
    ($name:literal, $($key:ident = $value:expr),+ $(,)?) => {
        format!(concat!("\u{e}", $name, $("\u{1f}", stringify!($key), "={}",)+ "\u{f}"), $($value),+)
    };
}
