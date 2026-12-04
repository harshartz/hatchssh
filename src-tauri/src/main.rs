#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match nexssh_lib::cli::handle_args(&args) {
        nexssh_lib::cli::CliOutcome::Exit(code) => std::process::exit(code),
        nexssh_lib::cli::CliOutcome::LaunchGui => nexssh_lib::run(),
    }
}
