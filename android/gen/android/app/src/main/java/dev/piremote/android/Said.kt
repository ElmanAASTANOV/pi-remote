package dev.piremote.android

/** A text of the app by its name, with its values. The page makes the sentence, in the language of the app. See src-tauri/src/said.rs. */
fun said(name: String, vararg values: Pair<String, Any>) = values.joinToString("", "\u000e$name", "\u000f") { (key, value) -> "\u001f$key=$value" }
