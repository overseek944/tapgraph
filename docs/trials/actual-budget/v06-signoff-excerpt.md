# Test sign-off: http://localhost:5006/

**NOT READY by the rules below**

| Check | Done | Required | |
| --- | --- | --- | --- |
| Changed in this build and tested again | 4/168 (2%) | 100% | **short** |
| Critical journeys walked | 0/6 (0%) | 100% | **short** |
| High-risk sequences walked | 0/11 (0%) | 0% | ok |
| All scenarios | 50/5746 (1%) | 0% | ok |

## Changed and not tested since

- [hazard] Merge target is whichever payee happens to be first in the selection set
- [hazard] Bulk payee delete clears the selection before the delete finishes
- [hazard] Close account fails on a stale balance but the bank link is already gone
- [hazard] Pressing Create twice makes two accounts with the same name
- [hazard] Narrow: an account deleted by Close keeps its URL and shows 'All Accounts'
- [hazard] Link accounts dialog fires every link and unlink at once and closes
- [hazard] Provider set-up fails on the second secret but the first one is already saved
- [hazard] Reset credentials runs instantly, one secret at a time, and leaves linked accounts pointing at nothing
- [hazard] Deleting a payee that transactions and rules still use
- Back on Payees (in Settings)
- Filter payees… on Payees (in Settings)
- Payee row on Payees (in Settings)
- View rules on Payees (in Settings)
- Create rule on Payees (in Settings)
- Delete on Payees (in Settings)
- All release notes on Notifications
- Blog on Notifications
- Community (Discord) on Notifications
- View on actualbudget.org on Notifications
- Read the full post on Notifications
- Changes (\d+) on Notifications
- Move up on Account group menu sheet (Account group menu)
- Move down on Account group menu sheet (Account group menu)
- Rename on Account group menu sheet (Account group menu)
- Add account on Account group menu sheet (Account group menu)
- Delete on Account group menu sheet (Account group menu)
- Cancel on Account group menu sheet (Account group menu)
- Rename on Account menu sheet (Account menu)
- Show running balance on Account menu sheet (Account menu)
- Hide reconciled transactions on Account menu sheet (Account menu)
- Reopen account on Account menu sheet (Account menu)
- Edit notes on Account menu sheet (Account menu)
- Set account group on Account menu sheet (Account menu)
- Reconcile on Account menu sheet (Account menu)
- Close account on Account menu sheet (Account menu)
- Amount on Reconcile (mobile) (Reconcile)
- Close on Reconcile (mobile) (Reconcile)
- Use last synced total on Reconcile (mobile) (Reconcile)
- Reconcile on Reconcile (mobile) (Reconcile)
- Save and continue on Akahu setup (Set-up Akahu)
- Close on Akahu setup (Set-up Akahu)
- Akahu on Akahu setup (Set-up Akahu)
- App ID Token: on Akahu setup (Set-up Akahu)
- User Access Token: on Akahu setup (Set-up Akahu)
- Key name on API key add/revoke (Add API key)
- Allow bank sync using shared connections on API key add/revoke (Add API key)
- Create key on API key add/revoke (Add API key)
