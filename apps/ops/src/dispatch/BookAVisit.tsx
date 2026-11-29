// Book a visit from Dispatch's head, as the redesign draws it: the client found by name or number first, then the one
// panel their own page books from (../clients/BookVisit.tsx), opening on what their page would. A visit booked has the
// board read again.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { useCallback, useState } from "react";
import { api } from "../api.ts";
import { BookVisit, firstChoiceOf } from "../clients/index.ts";
import { clients, dispatch } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { ClientChoice, type Found } from "../tasks/index.ts";

const copy = dispatch.book;

/** The chosen client's record read, then their booking panel; an erased client cannot be booked. */
function BookFor({ client, onClose }: { client: Found; onClose: (booked: boolean) => void }) {
  const read = useCallback(() => api.client(client.id), [client.id]);
  const [loaded, retry] = useLoad(read);
  if (loaded.state === "loading") return <PanelLoading />;
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;
  const record = loaded.value;
  if ("erased_at" in record) return null;
  return (
    <BookVisit
      clientId={record.id}
      name={record.name}
      prefill={{ choice: firstChoiceOf(record), replacing: record.history.replacement_due?.piece_code }}
      onClose={(booked) => {
        onClose(booked !== null);
      }}
    />
  );
}

export function BookAVisit({ onBooked }: { onBooked: () => void }) {
  const access = useAccess();
  const mayBook = access.mayCall("POST /api/visits") && access.mayCall("POST /api/clients/find");
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState<Found | null>(null);
  if (!mayBook) return null;
  const close = (booked: boolean) => {
    setOpen(false);
    setClient(null);
    if (booked) onBooked();
  };
  return (
    <>
      <Button
        icon={ACTION_ICONS.calendarPlus}
        variant="primary"
        size="small"
        onClick={() => {
          setOpen(true);
        }}
      >
        {clients.visits.book.open}
      </Button>
      {open && client === null && (
        <FormDrawer
          title={copy.title}
          onClose={() => {
            close(false);
          }}
        >
          <ClientChoice chosen={null} busy={false} failure={null} onChoose={setClient} />
        </FormDrawer>
      )}
      {open && client !== null && <BookFor client={client} onClose={close} />}
    </>
  );
}
