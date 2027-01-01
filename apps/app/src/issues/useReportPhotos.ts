// The photographs picked for a report (./RaiseScreen.tsx): up to three, each with its place from the moment it is picked
// and read by itself, so none is lost to another pick, or to another file that cannot be read.

import { begin } from "@maneman/web-kit/mid-act";
import { PROBLEM_PHOTOS_MAX } from "@rules/policy/problems.ts";
import { useEffect, useRef, useState } from "react";
import { readable } from "./small-photo.ts";

interface Picked {
  readonly id: number;
  /** As it will be sent; null while it is read. */
  readonly photo: Blob | null;
  readonly read: Promise<Blob | null>;
}

let ids = 0;

export function useReportPhotos() {
  const [picked, setPicked] = useState<readonly Picked[]>([]);
  /** What stands now: two picks, or a pick and a read, may come before the page is drawn again. */
  const now = useRef(picked);
  const [isUnread, setIsUnread] = useState(false);
  const [isOver, setIsOver] = useState(false);
  const isAny = picked.length > 0;
  useEffect(() => (isAny ? begin("keeping") : undefined), [isAny]);

  const put = (next: readonly Picked[]) => {
    now.current = next;
    setPicked(next);
  };
  const without = (id: number) => now.current.filter((each) => each.id !== id);

  const pick = (files: readonly File[]) => {
    const room = PROBLEM_PHOTOS_MAX - now.current.length;
    setIsOver(files.length > room);
    setIsUnread(false);
    const added = files.slice(0, room).map((file): Picked => ({ id: ++ids, photo: null, read: readable(file) }));
    put([...now.current, ...added]);
    for (const { id, read } of added) {
      void read.then((photo) => {
        // Taken out meanwhile.
        if (!now.current.some((each) => each.id === id)) return;
        if (photo === null) setIsUnread(true);
        put(photo === null ? without(id) : now.current.map((each) => (each.id === id ? { ...each, photo } : each)));
      });
    }
  };
  const remove = (id: number) => {
    setIsOver(false);
    put(without(id));
  };
  /** All of them, once each is read; null in the place of one that could not be. */
  const allRead = () => Promise.all(now.current.map((each) => each.read));
  return { picked, isUnread, isOver, pick, remove, allRead };
}
