import { appEn } from './app';
import { formatCopyEn } from './format-copy';
import { foodEn } from './food-copy';
import { micronutrientEn } from './micronutrient-copy';
import { foodAiEn } from './food-ai-copy';
import { proEn } from './pro-copy';
import { loggerEn } from './logger-copy';
import { progressionEn } from './progression-copy';
import { trainingEn } from './training-copy';
import { planEn } from './plan-copy';
import { progressEn } from './progress-copy';
import { statesEn } from './states-copy';
import { authEn } from './auth-copy';
import { dateEn } from './date-copy';
import { authCodeEn } from './auth-code-copy';
import { workspaceEn } from './workspace-copy';
import { gymOwnerEn } from './gym-owner-copy';
import { gymJoinEn } from './gym-join-copy';
import { gymChallengeEn } from './gym-challenge-copy';
import { gymVisitEn } from './gym-visit-copy';
import { settingsEn } from './settings-copy';
import { manageEn } from './manage-copy';
import { relinkEn } from './relink-copy';
import { bodyMapEn } from './body-map-copy';
import { barcodeEn } from './barcode-copy';
import { packagedEn } from './packaged-copy';
import { healthEn } from './health-copy';
import { importEn } from './import-copy';
import { widgetEn } from './widget-copy';
import { reportEn } from './report-copy';
import { updateEn } from './update-copy';
import { pushEn } from './push-copy';
import { sessionEditEn } from './session-edit-copy';
import { substitutionEn } from './substitution-copy';
export const en = {
  ...appEn,
  ...formatCopyEn,
  ...statesEn,
  ...authEn,
  ...authCodeEn,
  ...dateEn,
  ...workspaceEn,
  ...gymOwnerEn,
  ...gymJoinEn,
  ...gymVisitEn,
  ...gymChallengeEn,
  ...foodEn,
  ...foodAiEn,
  ...proEn,
  ...micronutrientEn,
  ...loggerEn,
  ...progressionEn,
  ...trainingEn,
  ...planEn,
  ...progressEn,
  ...settingsEn,
  ...manageEn,
  ...sessionEditEn,
  ...substitutionEn,
  ...relinkEn,
  ...bodyMapEn,
  ...barcodeEn,
  ...packagedEn,
  ...healthEn,
  ...importEn,
  ...widgetEn,
  ...reportEn,
  ...updateEn,
  ...pushEn,
  appearance: 'Appearance',
  appearanceIntro: 'Find your focus. Choose how FitLog looks on your device.',
  colorScheme: 'Colour theme',
  system: 'Use device setting',
  systemDetail: 'Follow your device’s light or dark appearance.',
  light: 'Light',
  lightDetail: 'A clear view, even in daylight.',
  dark: 'Dark',
  darkDetail: 'Easy on the eyes, ready for the gym floor.',
  selected: 'Selected',
  preview: 'Preview',
  previewTitle: 'A little stronger,\nevery week.',
  previewBody: 'Make room for your next good session.',
  sampleAction: 'Start workout',
  previewHint: 'Just an example.',
  savedLocally: 'Your appearance is saved on this device.',
  storageReadError: 'Your saved appearance couldn’t be loaded. Choose a theme to save it again.',
  storageWriteError: 'This theme is active, but couldn’t be saved. Try saving it again.',
  retrySave: 'Save appearance again',
  loading: 'Loading your appearance',
  componentGallery: 'Component gallery',
  galleryIntro: 'Development preview of shared controls. All content below is illustrative.',
  primaryButton: 'Primary action',
  secondaryButton: 'Secondary action',
  disabledButton: 'Unavailable action',
  loadingButton: 'Saving',
  exampleComplete: 'Example action complete.',
  bodySample: 'Build a routine that works for you.',
  errorSample: 'Couldn’t save. Check your connection and try again.',
  backToAppearance: 'Back to appearance',
  notFound: 'Page not found',
  notFoundBody: 'This page isn’t available. It may have moved or been removed.',
  kitTitle: 'Component kit',
  kitIntro: 'Every shared component in the current theme. All content is illustrative.',
  kitButtons: 'Buttons',
  kitOutlineButton: 'Outline action',
  kitLogSet: 'Log set',
  kitProgress: 'Progress',
  kitRestTimer: 'Rest timer',
  kitRestFigure: '0:54',
  kitRestSpoken: '54 seconds left',
  kitSyncLabel: 'Syncing sets',
  kitProteinLabel: 'Protein',
  kitGramUnit: 'g',
  kitRestLess: '−15 s',
  kitRestMore: '+15 s',
  kitRestSkip: 'Skip',
  kitUnits: 'Units',
  kitKg: 'kg',
  kitLb: 'lb',
  kitCoach: 'Coach proposals',
  kitCoachLabel: 'Coach suggests',
  kitCoachTitle: 'Log 80 kg × 8',
  kitCoachDetail: 'Last time: 77.5 kg × 8',
  kitCoachAction: 'Log 80 × 8',
  kitCoachNotNow: 'Not now',
  kitCoachAccepted: 'Added to your log',
  kitCoachDismissed: 'Not used',
  kitFoodTitle: 'Rice, 1 cup',
  kitUnsure: 'Unsure',
  kitChips: 'Chips and badges',
  kitChipPr: 'PR pace',
  kitChipFreeze: 'Freeze left',
  kitChipChest: 'Chest',
  kitBadgeBarbell: 'Barbell exercise',
  kitRows: 'Rows and cards',
  kitRowTitle: 'Bench press',
  kitRowSupporting: '3 sets · last 80 kg',
  kitRowTrailing: '80 kg',
  kitCardTitle: 'This week’s win',
  kitCardBody: 'Four sessions, all on plan.',
  kitBanners: 'Banners',
  kitBannerLogged: 'Set 3 logged',
  kitBannerLoggedBody: 'Estimated max 96 kg.',
  kitBannerOffline: 'You are offline',
  kitBannerOfflineBody: 'Showing saved data. Last updated 2 minutes ago.',
  kitBannerWarn: 'Maintenance tonight',
  kitBannerWarnBody: 'Logging keeps working.',
  kitBannerError: 'Couldn’t sync',
  kitBannerErrorBody: 'Your sets are safe on this phone.',
  kitTryAgain: 'Try again',
  kitDismiss: 'Dismiss',
  kitStates: 'Shared states',
  kitStateLoading: 'Loading your history',
  kitStateEmpty: 'No sessions yet',
  kitStateEmptyBody: 'Log your first workout to see it here.',
  kitStateFiltered: 'No matches',
  kitStateFilteredBody: 'Try a different filter.',
  kitClearFilters: 'Clear filters',
  kitStateError: 'Couldn’t load',
  kitStateErrorBody: 'Check your connection and try again.',
  kitSupportRef: 'Support reference: FL-4F2A',
  kitStateUnauthorized: 'Not available to you',
  kitStateUnauthorizedBody: 'Ask the gym owner for access.',
  kitOverlays: 'Sheet and dialog',
  kitOpenSheet: 'Open sheet',
  kitSheetTitle: 'Add to Today',
  kitSheetBody: 'Choose what to add.',
  kitClose: 'Close',
  kitOpenDialog: 'Open dialog',
  kitDialogTitle: 'Discard this workout?',
  kitDialogBody: 'Your 3 logged sets will be removed.',
  kitDiscard: 'Discard',
  kitKeepTraining: 'Keep training',
  // Shell and navigation (DS-5).
  joinGym: 'Join gym',
  joinGymBody:
    'Open the invite link your gym sent you, or enter its code, to see your gym card here.',
  checkingAccess: 'Checking access',
} as const;

export type CopyKey = keyof typeof en;
