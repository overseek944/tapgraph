---
description: Read this codebase and build TapGraph's expected model (screens, touch points, journeys, hazards). Long-running and resumable.
---

Follow the playbook in `agent/SETUP.md` exactly (in the TapGraph repo or `node_modules/tapgraph/agent/SETUP.md`). Start with `npx tapgraph setup status`; if there is no queue yet, run `npx tapgraph code-scan .` first. Continue from wherever the queue is. Work unit by unit, checkpoint each with `npx tapgraph setup done <unit-id>`, and do not stop until the queue is empty and the cross-cutting pass is done, or until you are told to pause. $ARGUMENTS
