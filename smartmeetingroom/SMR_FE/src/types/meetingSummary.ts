import type { AgendaItem, Meeting, MeetingParticipant } from "./meeting";
import type { DocumentItem } from "./document";
import type { MeetingMinutes } from "./minutes";
import type { PersonalNote } from "./personalNote";
import type { VotingResults } from "./voting";

export interface MeetingSummary {
  meeting: Meeting;
  agenda_items: AgendaItem[];
  documents: DocumentItem[];
  participants: MeetingParticipant[];
  voting_results: VotingResults[];
  my_notes: PersonalNote[];
  minutes: MeetingMinutes | null;
}
