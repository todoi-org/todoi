# Credits: who made an Item

The agreed examples, as files. Unit, integration and browser tests read them, so a change to what Todoi
accepts or writes shows here first. The mapping is in [ADR 0013](../../../../../docs/adr/0013-an-items-creator-is-said-not-recorded.md).

| File | What it holds |
| --- | --- |
| `examples.json`, `examples.md` | The seven Items, as Todoi exports them in each format: no byline, a person, a person with an AI, with a separate agent, with someone who answers for the agent, a chain of agents, and an agent on its own |
| `edge-cases.json`, `edge-cases.md` | A Subitem, a name nobody in the Project has, a custom field called `author-version` that isn't about the credit, a label whose words are in another order than its details, version `5.10`, and an agent's name with a comma |
| `forms.json` | One Item written the three ways an import accepts: the phrase alone (A), extra fields (B) and `creator` (C) |
| `conflict.json` | An author line that says Opus 5.6 beside details that say 5.5: shown to a person, never settled by Todoi |
| `stored-by-0.2.1.json` | Items as Todoi 0.2.1 stored them: imported with every credit field, which it read `author` alone of, and typed in Todoi. `ROBIN` stands for the account's id. 0.2.0 wrote the same |
| `from-0.2.1.json`, `from-0.2.1.md` | That Project as 0.2.1 downloaded it. Made by the released code, so never edit these three by hand |

`examples.json` and `edge-cases.json` are exactly what a download gives, byte for byte. The Markdown files say the same
credits without the AI's separate details, which Markdown has no place for.
