fn main() {
    match pi_remote::login::asked_by_ssh() {
        Some(true) => {}
        Some(false) => std::process::exit(1),
        None => pi_remote::run(),
    }
}
