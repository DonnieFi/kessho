// Fixed local copy for the Studio view and the optional redacted report.
export const states={review:'Checks to repeat',conflict:'Conflicting evidence',abstain:'No direct physical match',
  incomplete:'Evidence unavailable'}
export const advice={
  mixed:'Both completion and interruption were recorded. Inspect the failure notes and repeat the checks before relying on either outcome.',
  interrupted:'Review the interruption phase and the operator’s notes before another attempt.',
  above:'Each reading interval is above the nominal value. Re-measure this feature on a separate sample.',
  below:'Each reading interval is below the nominal value. Re-measure this feature on a separate sample.',
  uncertain:'The readings do not establish a common direction. Check the measurement method and required tolerance.',
  conflict:'The reading intervals do not overlap. Check sample identity, the instrument and method before drawing conclusions.',
  insufficient:'Record the feature, nominal size, method, resolution and uncertainty to compare fit.'
}

export const limits='These records cannot establish a cause, a safe tolerance or a preferred setting. No changes were made.'
