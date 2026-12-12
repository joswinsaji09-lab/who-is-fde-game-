// Mission content. `public` is sent to the players; `answer` stays on the server.

export const TASKS = {
  1: {
    public: {
      type: 'multi',
      intro:
        '"Our company is facing major technical issues. Customer data is not syncing, the AI system is producing incorrect results, and our dashboard is unavailable. We need your team to fix these issues."',
      prompt: 'Select ALL the real problems the client reported (3 correct).',
      options: [
        { id: 'sync', label: 'Customer data is not syncing' },
        { id: 'wifi', label: 'The office Wi-Fi password expired' },
        { id: 'ai', label: 'The AI system gives incorrect results' },
        { id: 'coffee', label: 'The coffee machine is broken' },
        { id: 'dashboard', label: 'The company dashboard is unavailable' },
        { id: 'logo', label: 'The client wants a new logo' },
      ],
    },
    check: (a) => sameSet(a, ['sync', 'ai', 'dashboard']),
  },
  2: {
    public: {
      type: 'cells',
      intro: 'The customer records arriving from the client are corrupted, so they fail to sync.',
      prompt: 'Click the 3 bad cells: an invalid email, a missing value and an impossible number. Then submit.',
      columns: ['ID', 'Name', 'Email', 'Age', 'City'],
      rows: [
        ['C-101', 'Priya Nair', 'priya@mail.com', '29', 'Kochi'],
        ['C-102', 'Lukas Weber', 'lukas.weber.mail.com', '41', 'Frankfurt'],
        ['C-103', 'Aisha Khan', 'aisha@mail.com', '35', 'Dubai'],
        ['C-104', 'Tom Baker', 'tom@mail.com', '52', ''],
        ['C-105', 'Mei Lin', 'mei@mail.com', '214', 'Singapore'],
      ],
    },
    check: (a) => sameSet(a, ['1-2', '3-4', '4-3']),
  },
  3: {
    public: {
      type: 'ai',
      intro: 'The client\'s fruit-recognition AI is sorting products wrongly. Check its predictions.',
      prompt: 'Step 1: pick the WRONG prediction. Step 2: choose the data that would fix the model.',
      predictions: [
        { id: 'banana', input: '🍌', output: 'Banana' },
        { id: 'apple', input: '🍎', output: 'Apple' },
        { id: 'lemon', input: '🍋', output: 'Banana' },
        { id: 'grapes', input: '🍇', output: 'Grapes' },
        { id: 'orange', input: '🍊', output: 'Orange' },
      ],
      fixes: [
        { id: 'monitor', label: 'Buy a bigger monitor for the AI' },
        { id: 'lemons', label: 'Add more labelled photos of lemons to the training data' },
        { id: 'delete', label: 'Delete all the training data' },
        { id: 'colour', label: 'Change the dashboard colour to yellow' },
      ],
    },
    check: (a) => a && a.wrong === 'lemon' && a.fix === 'lemons',
  },
  4: {
    public: {
      type: 'order',
      intro: 'The systems cannot talk to each other. Build the data pipeline so information flows end to end.',
      prompt: 'Drag the components into the slots in the order the data flows.',
      items: [
        { id: 'ai', label: 'AI SYSTEM', icon: '🧠' },
        { id: 'dashboard', label: 'DASHBOARD', icon: '📊' },
        { id: 'database', label: 'DATABASE', icon: '🗄️' },
        { id: 'api', label: 'API', icon: '🔌' },
      ],
    },
    check: (a) => Array.isArray(a) && a.join(',') === 'database,api,ai,dashboard',
  },
  5: {
    public: {
      type: 'single',
      intro: 'The main server has crashed and the dashboard is offline.',
      monitor: [
        'CPU ........ 12%   OK',
        'MEMORY ..... 48%   OK',
        'NETWORK .... ONLINE',
        'DISK ....... 100%  FULL',
        'LOG: ERROR - write failed: No space left on device',
      ],
      prompt: 'Read the server monitor. Which action brings the system back online?',
      options: [
        { id: 'unplug', label: 'Unplug the network cable' },
        { id: 'logs', label: 'Archive and clear old log files to free disk space, then restart' },
        { id: 'cpu', label: 'Buy a faster CPU' },
        { id: 'db', label: 'Delete the customer database' },
      ],
    },
    check: (a) => a === 'logs',
  },
};

function sameSet(a, b) {
  if (!Array.isArray(a)) return false;
  const s = new Set(a);
  return s.size === b.length && b.every((x) => s.has(x));
}

export function publicTasks() {
  const out = {};
  for (const [k, v] of Object.entries(TASKS)) out[k] = v.public;
  return out;
}
