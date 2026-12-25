/** Copy for the calendar date field (ui/DateField). The Hindi is unreviewed (OW-13). */
export const dateEn = {
  datePlaceholder: 'Choose a date',
  dateChooseYear: 'Change the year',
  dateChooseMonth: 'Change the month',
  dateEarlierYears: 'Earlier years',
  dateLaterYears: 'Later years',
  dateYearsShown: '{first} to {last}',
  datePreviousMonth: 'Previous month',
  dateNextMonth: 'Next month',
} as const;

export const dateHi = {
  datePlaceholder: 'तारीख़ चुनें',
  dateChooseYear: 'साल बदलें',
  dateChooseMonth: 'महीना बदलें',
  dateEarlierYears: 'पहले के साल',
  dateLaterYears: 'बाद के साल',
  dateYearsShown: '{first} से {last}',
  datePreviousMonth: 'पिछला महीना',
  dateNextMonth: 'अगला महीना',
} as const satisfies Record<keyof typeof dateEn, string>;
