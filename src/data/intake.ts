/**
 * The questions on /start/. Answers post to the Google Form behind
 * `site.intake`, so ids, option wording and required flags must match that
 * form: Google drops an answer sheet that doesn't fit, and can't tell us.
 * Changed a question in Google Forms? Change it here too.
 */
type Base = { id: number; label: string; hint?: string; optional?: true };
export type IntakeQuestion = Base &
  (
    | { kind: 'many' | 'one'; options: string[] }
    | { kind: 'long' }
    | { kind: 'name' | 'email' }
  );

export const intakeQuestions: IntakeQuestion[] = [
  {
    id: 234958338,
    kind: 'many',
    label: 'What do you need help with?',
    hint: 'Pick all that fit.',
    options: [
      'Personal website',
      'Business website or online store',
      'AI or automation',
      'IT help',
      'Advice or tutoring',
      'Not sure yet',
      'Other',
    ],
  },
  {
    id: 734776262,
    kind: 'long',
    label: 'What are you trying to get done?',
    hint: 'A few sentences is plenty. What would a good result look like?',
  },
  {
    id: 1739327393,
    kind: 'long',
    label: 'What do you have today?',
    hint: 'A current site, examples you like, tools you use. Nothing yet is fine.',
    optional: true,
  },
  {
    id: 564851132,
    kind: 'one',
    label: 'When do you need it?',
    options: ['As soon as possible', 'Within a month', 'In 1 to 3 months', 'No rush'],
  },
  {
    id: 2067714854,
    kind: 'one',
    label: 'What is your rough budget?',
    options: ['Under $1,000', '$1,000 to $5,000', '$5,000 to $10,000', 'Over $10,000', 'Not sure yet'],
  },
  { id: 588958464, kind: 'name', label: 'Your name' },
  { id: 76889225, kind: 'email', label: 'Your email' },
];
