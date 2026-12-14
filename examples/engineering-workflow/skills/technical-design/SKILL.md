---
name: technical-design
description: Design changes that cross module boundaries or alter a shared contract.
---

Trace one accepted example through the existing components. State which inputs, outputs, defaults and failure paths must remain compatible. Separate shared behavior from consumer-specific choices.

Compare the smallest viable design with one alternative. For filtering, decide where matching is defined and whether pagination belongs to each consumer. Call out unresolved business rules instead of inventing them.

Hand off the chosen contract, affected modules, compatibility checks, integration example and rollback approach. Pause dependent work if the choice needs confirmation.
