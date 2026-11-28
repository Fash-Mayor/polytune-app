import { supabase } from "../utils/supabase";

export const DAILY_REPORT_LIMIT = 16;
export const MAX_SYNC_NOTE_CHARS = 500;
export const MAX_BUG_DETAILS_CHARS = 2_000;

function formatReportInsertError(
  error: { code?: string; message?: string },
  fallbackPrefix: string,
): Error {
  const msg = error?.message?.trim() || "Could not submit your report right now.";
  if (
    error?.code === "P0001" ||
    /reports per day|already reported|sign in|too long/i.test(msg)
  ) {
    return new Error(msg);
  }
  return new Error(`${fallbackPrefix}: ${msg}`);
}

async function requireAuthenticatedUserId(): Promise<string> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) {
    throw new Error("Please sign in to submit a report.");
  }
  return userId;
}

export const ReportingService = {
  async reportSyncIssue(
    title: string,
    artist: string,
    note?: string,
  ): Promise<void> {
    try {
      const userId = await requireAuthenticatedUserId();

      // 1. Sanitize inputs to prevent trailing space failures
      const cleanTitle = title.trim().replace(/\s+/g, " ");
      const cleanArtist = artist.trim().replace(/\s+/g, " ");
      const cleanNote = note?.trim() ?? "";
      if (cleanNote.length > MAX_SYNC_NOTE_CHARS) {
        throw new Error(
          `Note cannot exceed ${MAX_SYNC_NOTE_CHARS} characters.`,
        );
      }
      const escapeLike = (v: string) => v.replace(/[\\%_]/g, (m) => `\\${m}`);

      // 2. Add high-visibility diagnostics to your Metro terminal
      console.log(
        `[REPORT QUERY] Looking up: "${cleanTitle}" by "${cleanArtist}"`,
      );

      // 3. Fetch the exact song ID using case-insensitive matching
      const { data: song, error: songError } = await supabase
        .from("songs")
        .select("id")
        .ilike("title", escapeLike(cleanTitle)) // Matches 'Soso' even if input is 'soso'
        .ilike("artist", escapeLike(cleanArtist)) // Matches 'Omah Lay' even if input is 'omah lay'
        .limit(1)
        .maybeSingle();

      if (songError) {
        throw new Error(`Database lookup failed: ${songError.message}`);
      }

      if (!song) {
        throw new Error(
          "Track target match failed. Track lyrics do not exist in the DB.",
        );
      }

      // 4. Insert the report (rate-limited in Postgres to 6/day shared pool)
      const { error: bugError } = await supabase.from("reported_bugs").insert([
        {
          user_id: userId,
          song_id: song.id,
          bug_description: cleanNote
            ? `Sync/translation deviation flagged by user via the NowPlaying overlay panel. User note: ${cleanNote}`
            : "Sync/translation deviation flagged by user via the NowPlaying overlay panel.",
        },
      ]);

      if (bugError) {
        throw formatReportInsertError(bugError, "Failed to log report");
      }
    } catch (error: any) {
      console.error("[REPORTING SERVICE ERROR]", error.message);
      throw error;
    }
  },

  async reportBug(details: string): Promise<void> {
    try {
      const userId = await requireAuthenticatedUserId();
      const cleanDetails = details.trim();
      if (!cleanDetails) {
        throw new Error(
          "Please describe the bug you encountered before submitting.",
        );
      }
      if (cleanDetails.length > MAX_BUG_DETAILS_CHARS) {
        throw new Error(
          `Bug details cannot exceed ${MAX_BUG_DETAILS_CHARS.toLocaleString()} characters.`,
        );
      }

      const { error } = await supabase.from("reported_bugs").insert([
        {
          user_id: userId,
          bug_description: `feedback-bug-report: ${cleanDetails}`,
        },
      ]);
      if (error) {
        throw formatReportInsertError(error, "Failed to log bug");
      }
    } catch (error: any) {
      console.error("[REPORTING SERVICE ERROR]", error.message);
      throw error;
    }
  },
};