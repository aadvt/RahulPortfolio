import { create } from 'zustand';
import { FEEDBACK } from './stops';

export const usePhoneNotes = create<{ index: number }>(() => ({ index: 0 }));

export function stepNote(direction: number) {
  const index = usePhoneNotes.getState().index + Math.sign(direction);
  if (!direction || index < 0 || index >= FEEDBACK.length) return false;
  usePhoneNotes.setState({ index });
  return true;
}
