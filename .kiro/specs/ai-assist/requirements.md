# Requirements: AI Assist

1. THE SYSTEM SHALL translate a plain-English request into a HyperTalk script with no network and no key (offline translator).
2. WHERE the user configures an OpenAI-compatible endpoint THE SYSTEM SHALL use it for open-ended requests.
3. WHEN a model returns a script THE SYSTEM SHALL parse it; IF it fails THEN the parser error SHALL be sent back once for repair; IF it still fails THEN the offline translator SHALL be used and the user told.
4. FOR ALL input text the offline translator SHALL produce a script that parses (property-based).
5. THE SYSTEM SHALL show a plain-English explanation of the generated script before it is applied, and let the user Replace or Add (merging into an existing handler of the same name without losing it).
6. API keys SHALL stay in localStorage and be sent only to the configured URL.
