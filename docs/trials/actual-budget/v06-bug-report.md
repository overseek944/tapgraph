# Starting balance 1e3 is saved as 13.00

## Where

- Screen: **Account › Add account** (in the code: Account)
- Address: http://127.0.0.1:5007/accounts/06359731-ef6b-40a0-8daa-76dbef04ef97
- Window width: 1400 px (wide layout)
- tester Asha (scripted), signed in as file-owner, build 26.12.0
- Browser: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36
- When: 2026-12-12T06:12:55.705Z

## Steps to reproduce

```
Start at http://127.0.0.1:5007/login
1. Type into “Password” → Sign in to this Actual instance
2. Click “Sign in” → Actual
3. Click “Create new file” → Budget
4. Click “Close” → Budget
5. Click “Add account” → Add account › Add account
6. Click “Create a local account” → Create Local Account › Create Local Account
7. Type into “Name:” → Create Local Account › Create Local Account
8. Type into “Balance:” → Create Local Account › Create Local Account
9. Click “Create” → All accounts
10. Click “Add account” → Account › Add account
11. Click “Create a local account” → Account › Add account
   (Bug reported: Starting balance 1e3 is saved as 13.00)
```

## What was expected

Rejected, or 1000.00

## Around the last step

- Last action: Click “Create a local account” → Account › Add account

## What the code says

- “Create a local account” (Add account chooser): pushModal 'add-local-account' (with account group / off-budget presets). Changes: modals.stack

## Attached

- Screenshot: `bug-2026-12-12T06-12-55.png`
- Recorded session (open it in the TapGraph side panel and press Return here to replay the steps): `bug-2026-12-12T06-12-55.trace.json`

_Steps, requests and errors were recorded by TapGraph. Text typed into fields is never recorded; add it by hand where it matters._