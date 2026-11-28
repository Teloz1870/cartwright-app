---
"create-cartwright": patch
---
The AI scaffolder's interview now checks the shop brief the model returns against the brief schema before anything is built: an invalid slug, a colour that is not hex, an unknown country or currency code, or more than 40 products is sent back to the model with the problems listed (at most twice), and if it is still wrong the CLI stops with one clear message instead of scaffolding from it. The interview also ends: after 12 questions the model is told to finish with what it has.
