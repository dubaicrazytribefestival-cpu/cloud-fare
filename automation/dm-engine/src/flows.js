// Keyword flows. Source of truth for DM copy: .claude/skills/dubai-bachata-social/references/communication-playbook.md
// Rules (enforced by test/flows.test.js):
//  - every keyword is unique across flows
//  - DM text <= 1000 chars (Instagram limit), public replies <= 300 chars
//  - no package prices; only the AED 50 trial may appear
//  - every DM ends with a next step (question, WhatsApp link or class times)

const WA = '971586425833';
export const waLink = (flowId) =>
  `https://wa.me/${WA}?text=${encodeURIComponent(`Hi! I came from Instagram (${flowId}) and want to book a trial class`)}`;

const CLASS_LINE = 'Foundation is Sunday 8 PM and Thursday 7:30 PM at Dance Case Studio, JLT.';

// Rotated so Instagram does not see identical replies (spam signal).
export const PUBLIC_REPLIES = [
  'Sent you a DM {name} 💃',
  'Check your DMs {name} 🙌',
  'Just sent it {name}, check your inbox 📩',
  'In your DMs now {name} 🔥',
  'Done {name}! Look in your message requests if you can’t see it 💌',
];

export const FLOWS = [
  {
    id: 'START',
    keywords: ['start', 'class', 'sunday', 'trial', 'book'],
    dm: `Hey {name}! So happy you want to start 💃 Foundation runs Sundays 8 PM and Thursdays 7:30 PM at Dance Case Studio, JLT (Fortune Executive Tower, Cluster T), and a new group starts the first Sunday of every month. No partner or experience needed, and the trial is AED 50. Which day suits you? Book in one tap on WhatsApp: ${waLink('START')}`,
  },
  {
    id: 'SOCIAL',
    keywords: ['social'],
    dm: `Hey {name}! Going out to dance? 🔥 Our Latin nights: Thursday Room 44, Friday SoBe, Saturday TT DXB. If you're new to socials, come to Sunday Foundation first and we'll get you ready. Want the details for this week? Reply YES or message us: ${waLink('SOCIAL')}`,
    followups: {
      yes: `Here's this week 🔥 Thursday Room 44, Friday SoBe, Saturday TT DXB. Message us for times and guest list: ${waLink('SOCIAL-YES')}`,
    },
  },
  {
    id: 'PRACTICE',
    keywords: ['practice'],
    dm: `Monday Practice Session is at D World Dance Studio, AED 30. All levels dance together, it's the best way to lock in what you learn. Want a spot this Monday? ${waLink('PRACTICE')}`,
  },
  {
    id: 'BACHATA',
    keywords: ['bachata', 'dance'],
    dm: `Hey {name}! Are you completely new to bachata, or have you danced before? Reply NEW or DANCED and I'll tell you which class fits you best 💃`,
    followups: {
      new: `Perfect, Foundation is made for you 💃 ${CLASS_LINE} No partner needed, trial is AED 50. Book in one tap: ${waLink('BACHATA-NEW')}`,
      danced: `Love it 🔥 Tell us a bit about your level on WhatsApp and we'll place you in the right group: ${waLink('BACHATA-DANCED')}`,
    },
  },
  {
    id: 'FESTIVAL',
    keywords: ['festival'],
    dm: `The Latin Crazy Festival is on 26–29 March 2027 in Dubai 🎉 Full Pass and Premium Pass. Want the pass details the moment they open? Reply YES and you're on the list.`,
    followups: {
      yes: `You're on the list 🎉 We'll message you the moment passes open. Questions before then? ${waLink('FESTIVAL-YES')}`,
    },
  },
  {
    id: 'SOLO',
    keywords: ['solo'],
    dm: `Your 3-step solo drill 💃 1) Start with your basic, always. 2) Add ONE thing: shoulders, arms or a pause. 3) Pick one instrument (the güira is easiest) and move to that. Do it to one song a day this week. Want to practise with us? ${CLASS_LINE} Book: ${waLink('SOLO')}`,
  },
  {
    id: 'ROOTS',
    keywords: ['roots'],
    dm: `Here's your bachata family tree 🌳 Roots: body movement, musicality, culture, first step. Dances that grew out of it: Moderna · Sensual · Fusion · BachaZouk. Start at the roots, then explore one at a time. Want to build your roots with us? ${CLASS_LINE} Reply START and we'll save you a spot.`,
  },
  {
    id: 'AGAIN',
    keywords: ['again'],
    dm: `Your 3 tips 💃 1) Eyes up, not on your feet. 2) Match your partner's level. 3) Leave space for them to play with the music. Want to practise this? ${CLASS_LINE} Book: ${waLink('AGAIN')}`,
  },
  {
    id: 'BASIC',
    keywords: ['basic'],
    dm: `Your 2-minute drill 💃 Put on one slow bachata song. Soft knees, full weight on each step, count 1-2-3-tap. Don't move the hip on purpose: let it follow. One song a day this week. Want feedback? ${CLASS_LINE} Book: ${waLink('BASIC')}`,
  },
  {
    id: 'FIRST',
    keywords: ['first'],
    dm: `Your first-social checklist 💃 Comfy shoes with a smooth sole · water · arrive in the first hour while it's quieter · 3 moves are enough (basic, right turn, cross body) · smile and an open hand to ask · a 'no' is about their night, not you. Want a soft start? ${CLASS_LINE} Book: ${waLink('FIRST')}`,
  },
  // MUSIC (FX-4) is disabled until the owner picks the 3 songs. Enabling it with a placeholder would DM "[3 songs]".
  // { id: 'MUSIC', keywords: ['music'], dm: '...' },
];

// Words that look like keywords inside normal sentences. A comment only triggers if the keyword
// is the whole comment or is written in CAPS, unless the flow is listed here as "strict: false".
// Prevents "my first time!" from firing FIRST or "start dancing again" firing AGAIN.
export const LOOSE_OK = new Set(['ROOTS', 'SOLO', 'BASIC', 'FESTIVAL', 'PRACTICE']);
