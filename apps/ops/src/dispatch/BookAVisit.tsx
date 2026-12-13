// Book a visit from Dispatch's head, as the redesign draws it: the client found by name or number first, then the one
// panel their own page books from (../clients/BookVisit.tsx), opening on what their page would. The drawer stays open
// while their record is read, and says there what went wrong, so closing it always starts again. A visit booked has
// the board read again.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Note } from "@maneman/ui/Note";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { failedRequestId, useLoad } from "@maneman/ui/useLoad";
import { useCallback, useEffect, useState } from "react";
import { api, type ClientRecord } from "../api.ts";
import { BookVisit, firstChoiceOf } from "../clients/index.ts";
import { clients, dispatch } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { ClientChoice, type Found } from "../tasks/index.ts";

const copy = dispatch.book;

/** The chosen client's record read, in the drawer: on its way, failed with a way to try again, or erased. */
function Reading({ client, onRead }: { client: Found; onRead: (record: ClientRecord) => void }) {
  const read = useCallback(() => api.client(client.id), [client.id]);
  const [loaded, retry] = useLoad(read);
  const record = loaded.state === "loaded" && !("erased_at" in loaded.value) ? loaded.value : null;
  useEffect(() => {
    if (record !== null) onRead(record);
  }, [record, onRead]);
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={failedRequestId(loaded)} />;
  if (loaded.state === "loaded" && "erased_at" in loaded.value) return <Note>{copy.erased}</Note>;
  return <PanelLoading />;
}

export function BookAVisit({ onBooked }: { onBooked: () => void }) {
  const access = useAccess();
  const mayBook = access.mayCall("POST /api/visits") && access.mayCall("POST /api/clients/find");
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState<Found | null>(null);
  const [record, setRecord] = useState<ClientRecord | null>(null);
  if (!mayBook) return null;
  const close = (booked: boolean) => {
    setOpen(false);
    setClient(null);
    setRecord(null);
    if (booked) onBooked();
  };
  return (
    <>
      <Button
        icon={ACTION_ICONS.calendarPlus}
        variant="primary"
        // As tall as the day and Day or Week beside it.
        size="control"
        onClick={() => {
          setOpen(true);
        }}
      >
        {clients.visits.book.open}
      </Button>
      {open && record === null && (
        <FormDrawer
          title={copy.title}
          onClose={() => {
            close(false);
          }}
        >
          {client === null ? (
            <ClientChoice chosen={null} busy={false} failure={null} onChoose={setClient} />
          ) : (
            <Reading client={client} onRead={setRecord} />
          )}
        </FormDrawer>
      )}
      {open && record !== null && (
        <BookVisit
          clientId={record.id}
          name={record.name}
          mobile={record.mobile}
          prefill={{ choice: firstChoiceOf(record), replacing: record.history.replacement_due?.piece_code }}
          onClose={(booked) => {
            close(booked !== null);
          }}
        />
      )}
    </>
  );
}
