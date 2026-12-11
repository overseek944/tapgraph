# Security

## What TapGraph touches

- The Chrome extension runs on the pages you test and records element roles and names, URLs, and request methods and paths. It does not record what is typed into fields. Recorded sessions stay in the browser's extension storage until you export them or connect the local hub.
- `tapgraph serve` listens on `127.0.0.1` only and refuses browser requests that do not come from an extension. It has no authentication: anything running on the same machine can read the live session.
- `tapgraph login` saves a browser storage state (cookies, local storage) to a file. Treat that file as a credential and keep it out of version control.
- Traces and graphs can contain personal or confidential data through element names and URLs (a customer name in a link, an internal hostname). Review them before sharing or attaching to public issues.
- The crawler clicks whatever is not on its deny list. Run it against staging, never production.

## Reporting a vulnerability

Please do not open a public issue. Contact the maintainers privately through the repository owner's GitHub profile (or GitHub's private vulnerability reporting, once the repository is public) with: what you found, how to reproduce it, and what an attacker could gain. You will get an acknowledgement, and a fix or a decision will follow before any public disclosure.

## Supported versions

The project is pre-1.0. Only the latest commit on `main` is supported.
