import { newCard, newPart, newStack, type Part, type Stack } from '../runtime/model';

const label = (name: string, text: string, x: number, y: number, w: number, h: number, fontSize = 16, color = '#b6ffcb', extra: Partial<Part> = {}): Part =>
  newPart('field', { name, text, x, y, w, h, fontSize, textColor: color, locked: true, bgColor: '', ...extra });

const button = (name: string, text: string, x: number, y: number, w: number, h: number, script: string, extra: Partial<Part> = {}): Part =>
  newPart('button', { name, text, x, y, w, h, script, ...extra });

/** The default stack: a small haunted house that shows off the scripting language. */
export function hauntedHouse(): Stack {
  const stack = newStack('The Haunted House');

  // ---- 1. Title ----
  const title = newCard('Title', { bgColor: '#12081c' });
  title.script = `on openCard
  play "thunder"
  visual effect "flash"
end openCard`;
  title.parts = [
    label('moon', '🌕', 500, 24, 100, 90, 72, '#ffe9a8', { bgColor: '' }),
    label('title', 'HAUNTED\nHOUSE', 60, 70, 460, 150, 56, '#ff9a3c'),
    label('tagline', 'A HyperCard stack, resurrected for 2026.', 62, 235, 480, 30, 16),
    button('Enter', 'Enter if you dare', 60, 290, 190, 44, `on mouseUp
  play "creak"
  visual effect "dissolve"
  go to next card
end mouseUp`),
    button('Workshop', 'How it works', 270, 290, 150, 44, `on mouseUp
  go to card "Workshop"
end mouseUp`, { style: 'outline', textColor: '#b6ffcb' }),
  ];

  // ---- 2. Foyer ----
  const foyer = newCard('Foyer', { bgColor: '#1a0f26' });
  foyer.script = `on openCard
  global visits
  if visits = empty then put 0 into visits
  add 1 to visits
  put "Times you have entered the foyer: " & visits into field "status"
  pass openCard
end openCard`;
  foyer.parts = [
    label('heading', 'The Foyer', 30, 20, 400, 50, 34, '#ff9a3c'),
    label('story', 'Dust hangs in the air. Three doors wait in the dark.\nOne of them is breathing.', 30, 75, 580, 60, 18),
    button('Left Door', '🚪 Left door', 40, 170, 170, 70, `on mouseUp
  play "creak"
  go to card "Seance"
end mouseUp`, { fontSize: 20 }),
    button('Right Door', '🚪 Right door', 235, 170, 170, 70, `on mouseUp
  play "creak"
  if random(2) = 1 then
    go to card "Crypt"
  else
    play "whisper"
    answer "The door is locked from the other side. Something knocks back."
  end if
end mouseUp`, { fontSize: 20 }),
    button('Back', '↩ Back outside', 430, 170, 170, 70, `on mouseUp
  go to first card
end mouseUp`, { style: 'outline', textColor: '#b6ffcb', fontSize: 18 }),
    label('status', '', 30, 340, 580, 30, 14, '#8a7aa8'),
  ];

  // ---- 3. Seance ----
  const seance = newCard('Seance', { bgColor: '#0e1020' });
  seance.script = `on openCard
  put 0 into field "candles"
  put 0 into field "dodges"
  hide button "Ghost"
  set the text of button "Light a candle" to "🕯️ Light a candle"
end openCard`;
  seance.parts = [
    label('heading', 'The Séance Room', 30, 20, 500, 50, 34, '#9b8cff'),
    label('story', 'Light five candles to call the spirit.\nThen try to catch it...', 30, 75, 560, 60, 18),
    label('candles label', 'Candles lit:', 30, 160, 160, 30, 18, '#ffe9a8'),
    label('candles', '0', 200, 140, 80, 60, 44, '#ffe9a8'),
    label('dodges', '0', 560, 360, 40, 24, 12, '#0e1020', { visible: false }),
    button('Light a candle', '🕯️ Light a candle', 30, 230, 230, 56, `on mouseUp
  add 1 to field "candles"
  play "chime"
  if field "candles" >= 5 then
    show button "Ghost"
    play "ghost"
    visual effect "flash"
    set the text of me to "The room is full of light"
  end if
end mouseUp`, { fontSize: 20, bgColor: '#ffd36a' }),
    button('Ghost', '👻', 400, 140, 100, 100, `on mouseUp
  play "boo"
  visual effect "glitch"
  answer "You caught me! Nobody ever catches me. Go on, leave through the foyer."
  go to card "Foyer"
end mouseUp

on mouseEnter
  if field "dodges" < 3 then
    add 1 to field "dodges"
    set the left of me to random(500)
    set the top of me to 120 + random(180)
    play "whisper"
  end if
end mouseEnter`, { style: 'plain', fontSize: 72, bgColor: '' }),
    button('Leave', '↩ Foyer', 500, 340, 120, 40, `on mouseUp
  go to card "Foyer"
end mouseUp`, { style: 'outline', textColor: '#b6ffcb' }),
  ];

  // ---- 4. Crypt ----
  const crypt = newCard('Crypt', { bgColor: '#0b140f' });
  crypt.script = `on openCard
  play "thunder"
  visual effect "shake"
end openCard`;
  crypt.parts = [
    label('heading', 'The Crypt', 30, 20, 400, 50, 34, '#47e08a'),
    label('story', 'Cold stone. A single coffin, lid slightly open.', 30, 75, 560, 40, 18),
    button('Coffin', '⚰️ Open the coffin', 40, 150, 230, 70, `on mouseUp
  play "creak"
  wait 1 second
  play "boo"
  visual effect "glitch"
  put "It was empty... or was it?" into field "result"
end mouseUp`, { fontSize: 20, bgColor: '#47e08a' }),
    label('result', '', 40, 250, 560, 60, 20, '#ff6f6f'),
    button('Run', '↩ Run away', 460, 340, 150, 40, `on mouseUp
  go to card "Foyer"
end mouseUp`, { style: 'outline', textColor: '#b6ffcb' }),
  ];

  // ---- 5. Workshop ----
  const workshop = newCard('Workshop', { bgColor: '#160d22' });
  workshop.parts = [
    label('heading', 'How to haunt this stack', 30, 15, 580, 50, 30, '#ff9a3c'),
    label('steps', [
      '1. Press "Author" (top bar) to edit. Drag parts to move and resize them.',
      '2. Select a part and edit its script on the right, for example:',
      '      on mouseUp  /  play "bell"  /  end mouseUp',
      '3. Stuck? Press ✨ AI Assist and describe it in plain English.',
      '4. The message box at the bottom runs one command, like: go to card "Crypt"',
      '5. Messages travel button → card → stack. Use "pass" to let them keep going.',
    ].join('\n'), 30, 75, 580, 220, 16),
    button('Start', '↩ Back to the start', 30, 330, 200, 44, `on mouseUp
  go to first card
end mouseUp`),
  ];

  stack.cards = [title, foyer, seance, crypt, workshop];
  return stack;
}
