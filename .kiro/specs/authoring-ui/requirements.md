# Requirements: Authoring UI

### U1 Browse and author modes
1. IN Browse mode clicking a button SHALL run its script and unlocked fields SHALL be editable.
2. IN Author mode clicking a part SHALL select it, dragging SHALL move it, dragging the corner SHALL resize it, arrow keys SHALL nudge it, and no scripts SHALL fire on card changes.

### U2 Inspector and script editor
1. THE SYSTEM SHALL show every part property and let the author change it.
2. WHILE the author types a script THE SYSTEM SHALL show whether it parses, and on error the line number; clicking the message SHALL select that line.
3. THE SYSTEM SHALL offer Format, Explain (plain English) and Run.

### U3 Persistence and sharing
1. THE SYSTEM SHALL autosave to localStorage and restore on load.
2. THE SYSTEM SHALL export and import stacks as JSON; imports SHALL be validated and clamped (sizes, colors, counts).

### U4 Message box
Typing one command and pressing Enter SHALL run it against the current card; Up/Down SHALL browse history.

### U5 Accessibility and motion
Controls have labels; focus is visible; `prefers-reduced-motion` shortens animations.
