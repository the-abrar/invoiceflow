// src/app/dashboard/[orgSlug]/invoices/invoice-timeline.tsx
// Server-rendered activity timeline for an invoice, newest first.

interface TimelineEvent {
  id: string;
  type: string;
  actorUserId: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}

interface InvoiceTimelineProps {
  events: TimelineEvent[];
  actorMap: Record<string, string>;
}

function eventLabel(event: TimelineEvent, actorMap: Record<string, string>): string {
  const actor = event.actorUserId ? actorMap[event.actorUserId] ?? "You" : "System";
  switch (event.type) {
    case "CREATED":
      return `Created by ${actor}`;
    case "SENT":
      return `Sent by ${actor}`;
    case "EMAIL_SENT": {
      const to = (event.meta?.to as string) ?? "";
      return `Email sent${to ? ` to ${to}` : ""} by ${actor}`;
    }
    case "EMAIL_FAILED":
      return `Email failed${actor ? ` (${actor})` : ""}`;
    case "PAID": {
      const note = (event.meta?.paymentNote as string) ?? "";
      return `Paid by ${actor}${note ? ` — "${note}"` : ""}`;
    }
    case "REVERTED":
      return `Reverted to sent by ${actor}`;
    default:
      return `${event.type} by ${actor}`;
  }
}

export function InvoiceTimeline({ events, actorMap }: InvoiceTimelineProps) {
  const ordered = [...events].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
  );

  if (ordered.length === 0) {
    return (
      <div className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm">
        <h3 className="text-sm font-bold text-gray-800 mb-3">Activity</h3>
        <p className="text-sm text-gray-500">No activity yet.</p>
      </div>
    );
  }

  return (
    <div className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm">
      <h3 className="text-sm font-bold text-gray-800 mb-3">Activity</h3>
      <div className="space-y-3">
        {ordered.map((event) => (
          <div key={event.id} className="flex gap-3 text-sm">
            <span className="w-20 text-gray-500">
              {new Date(event.createdAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            <span className="text-gray-800">{eventLabel(event, actorMap)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
