# Requirements: HyperTalk-lite language

## Introduction
A small, forgiving scripting language modelled on HyperTalk so that people can make cards interactive in plain English-like commands.

## Requirements

### R1 Handlers and messages
**User story:** As a stack author, I want to attach scripts to buttons, cards and the stack, so that things happen when I click, hover or arrive on a card.
1. WHEN a button is clicked THE SYSTEM SHALL send `mouseUp` to the button, then its card, then the stack, until a handler runs.
2. WHEN a handler executes `pass <message>` THE SYSTEM SHALL continue the message to the next level.
3. WHEN the user moves to another card THE SYSTEM SHALL send `closeCard` to the old card and `openCard` to the new card.
4. WHEN the stack loads THE SYSTEM SHALL send `openStack`, then `openCard` for the first card.

### R2 Commands
1. THE SYSTEM SHALL support `put`, `get`, `set the <property> of`, `go`, `show`, `hide`, `answer`, `ask`, `play`, `beep`, `wait`, `add`, `subtract`, `multiply`, `divide`, `visual effect`, `if/else`, `repeat` (forever, N times, while, until, with), `global`, `exit`, `next repeat`, `return`, `pass`.
2. WHEN a script uses a property or part that does not exist THE SYSTEM SHALL report which one, on which line.

### R3 Expressions
1. THE SYSTEM SHALL support numbers, strings, booleans, `& &&`, `+ - * / div mod ^`, comparisons, `contains`, `and or not`.
2. WHEN both operands of a comparison look like numbers THE SYSTEM SHALL compare numerically, otherwise case-insensitively as text.
3. WHEN an expression divides by zero THE SYSTEM SHALL raise a runtime error instead of producing Infinity.

### R4 Safety
1. WHEN a script runs more than 200,000 steps THE SYSTEM SHALL stop it with a readable error.
2. WHEN the user presses Stop or Escape THE SYSTEM SHALL abort the running script, including pending waits.
3. Script errors SHALL NOT crash the app; they appear in the error bar with the line number.

### R5 Round-tripping (property-based)
1. FOR ALL valid scripts, `parse(print(script))` SHALL equal `script` (ignoring line numbers).
2. FOR ALL valid scripts, formatting SHALL be idempotent.
3. FOR ALL text input, the parser SHALL either succeed or throw `HyperTalkError`, never any other error.
