// Every action the audit log records, as ./audit.ts writes it: the console's Activity names each in words
// (apps/ops/src/content/activity.ts), and the API's contract lists them.

/** Every action the log records. A new action is added here. */
export const AUDIT_ACTIONS = [
  "ops.call",
  // A change the API refused, under the request the call before it was written with (src/http/audit.ts).
  "call.refused",
  // A signed-in client's change, and a technician's step or a job they opened (src/http/audit.ts, auditSessionCall).
  "client.call",
  "tech.call",
  // The client's profile (docs/decisions/0042-client-profile.md).
  "consent.switch",
  "number_change.request",
  "number_change.withdraw",
  "number_change.restore",
  "number_change.decide",
  "deletion.request",
  "deletion.decide",
  // Ops erasing a client from their page, the day they ask.
  "person.erase",
  // A held referral grant (docs/decisions/0048-referrals.md), and an invite ops attach to a client who booked away
  // from its page (docs/decisions/0089-an-invite-is-not-lost.md).
  "referral.decide",
  "referral.attach",
  // Partners who send us clients on their own code (docs/decisions/0123-partner-referral-channels.md).
  "channel.add",
  "channel.change",
  "channel.pause",
  "channel.resume",
  // A line of the site or a WhatsApp message given new words on the Words page, or put back to the code's
  // (docs/decisions/0126-the-words-page.md).
  "word.set",
  // A flow's message given new words, and those words approved, which sends them to WhatsApp
  // (docs/decisions/0442-new-wording-goes-to-whatsapp.md).
  "flow_message.add",
  "flow_message.set",
  "flow_message.copy",
  "call_words.set",
  "call_words.approve",
  "call_words.discard",
  "call_words.back",
  "call_words.test",
  // A kind of call set up on the console (docs/decisions/0453-kinds-of-call.md).
  "call_kind.add",
  "call_kind.set",
  "call_kind.approve",
  "call_kind.discard",
  "call_kind.back",
  "call_kind.retire",
  "call_kind.restore",
  "call_kind.try_again",
  "call_kind.test",
  "call_rule.set",
  // A team's review of a call's score, a note on it, and a caller kept from one (docs/decisions/0465-calls-reviewed.md).
  "call.review",
  "call.note",
  "call.keep_caller",
  "message_words.set",
  "message_words.approve",
  "message_words.give_up",
  "message_words.go_back",
  "message_words.test",
  // A reply, a note or a chat closed in the Care inbox (docs/decisions/0130-replies-from-the-care-inbox.md).
  "chat.reply",
  "chat.note",
  "chat.close",
  "chat.link",
  "chat.unlink",
  "chat.save",
  // "Not a client" beside a chat, and taken back (docs/decisions/0396-whoever-writes-is-a-lead.md).
  "chat.not_a_client",
  "chat.a_lead_again",
  "care_person.move",
  "care_person.move_all",
  "care_rota.set",
  "care_leave.add",
  "care_leave.delete",
  "care_leave.restore",
  "city_matter.raise",
  "care_name.set",
  "quick_reply.add",
  "quick_reply.retire",
  "quick_reply.change",
  "qc_point.add",
  "qc_point.change",
  "qc_point.delete",
  "remedy.give",
  "remedy.ask",
  "remedy.approve",
  "remedy.decline",
  "call_ask.agree",
  "call_ask.decline",
  // The site's changed words published, for its next build (docs/decisions/0127-publishing-the-words.md).
  "word.publish",
  // The call library (docs/decisions/0454-the-call-library.md).
  "library.add",
  "library.replace",
  "library.back",
  "library.set",
  "library.check",
  "library.retire",
  "library.restore",
  // A partner's month paid, or a payment recorded by mistake taken off (docs/decisions/0124-partner-statements.md).
  "partner_payout.record",
  "partner_payout.delete",
  // A month's offline spend added, or taken off the figures (docs/decisions/0150-spend.md).
  "spend.add",
  "spend.remove",
  // Attribution (docs/decisions/0288-attribution-and-conversions.md): spend taken from an ad account's CSV, a campaign
  // link made or retired, a lead taken on a call, and what a client told ops of how they heard of us.
  "spend.import",
  "campaign_link.add",
  "campaign_link.retire",
  "campaign_link.delete",
  "lead.call",
  // A lead's contact logged, its owner changed, and the city staff set for a client
  // (docs/decisions/0413-leads-for-growth.md).
  "lead.contact",
  "lead.owner",
  "client.city",
  // The year a person was born, set on their page or at their demo (docs/decisions/0422-one-profile-one-timeline.md).
  "client.birth_year",
  // A client's own days from one service visit to the next, set on their page or at a service visit's close
  // (docs/decisions/0429-a-clients-own-service-interval.md).
  "client.service_every",
  "client.heard_from",
  // The campaign link ops tagged a client to, and the tag taken off (docs/decisions/0421-one-campaign-link-a-person.md).
  "client.link_tag",
  "client.link_untag",
  "client.named",
  // A first name they gave the assistant, by the call (docs/decisions/0461-what-a-call-is-told.md).
  "client.name_said",
  // A client's name corrected, two records of one client made one, and a second number of theirs taken off
  // (docs/decisions/0397-merging-two-clients.md).
  "client.rename",
  "client.merge",
  "client.number_remove",
  "client.sharing_stop",
  // The patch a client wears that we did not supply, and whether they may be called about it
  // (docs/decisions/0407-the-patch-they-wear.md).
  "client.current_patch",
  // A lead recorded as lost, or taken back (docs/decisions/0320-lead-stages.md).
  "client.lost",
  "client.lost_taken_back",
  "client.wrong_number_taken_off",
  // A cohort's members sent a WhatsApp message (docs/decisions/0367-messaging-a-cohort.md).
  "cohort.send",
  // Ops opening one of a client's photographs.
  "photo.view",
  // A client's rights over their data (docs/decisions/0049-dpdp.md).
  "pincode.launch",
  "data.export",
  "grievance.raise",
  "grievance.resolve",
  // Field operations (docs/decisions/0052-technician-sessions.md): ops ruling on a
  // no-show from its evidence, ops revoking the phone a technician works from, and letting them sign in again after.
  "no_show.decide",
  "technician_device.revoke",
  "technician.allow_sign_in",
  // A client disputing a no-show's charge, and ops ruling on it (docs/decisions/0096-a-no-shows-charge-and-its-dispute.md).
  "no_show.dispute",
  "no_show.dispute_rule",
  // Leave ops record on a technician, which then refuses those days to booking
  // and to the dispatch board alike (ADR 0062).
  "technician.leave",
  "technician.leave_cancelled",
  "technician.leave_restored",
  // A technician's ask for leave declined; an approved one records the leave, as technician.leave.
  "technician.leave_declined",
  // Ops adding a technician, changing their name, number or zone, and switching them off or back on.
  "technician.add",
  "technician.change",
  "technician.deactivate",
  "technician.reactivate",
  // One added by mistake, deleted before any work of theirs was recorded.
  "technician.delete",
  // A technician's own week of working hours, and where their day starts (docs/decisions/0210-booking-by-start-time.md).
  "technician.hours",
  "technician.home",
  "technician.reach",
  // A technician's seniority grade, the grades and the rates per visit (docs/decisions/0122-technician-pay-per-visit.md).
  "technician.pay_grade",
  "pay_grade.add",
  "pay_grade.rename",
  "pay_grade.delete",
  "pay_rate.set",
  // The business inputs ops set for themselves (docs/decisions/0061-ops-editable-inputs.md):
  // one of the rules, a price from a date, and whether we go to a pincode. A price still to
  // come taken back, and an area's name (docs/decisions/0071-what-ops-see-before-a-setting-changes.md).
  "setting.change",
  "price.set",
  "price.withdraw",
  "standard_cost.set",
  "target.set",
  "target.remove",
  // The day's half-slot times from a date (docs/decisions/0102-window-times.md).
  "slot_times.set",
  "slot_times.withdraw",
  "pincode.set",
  "pincode.rename",
  "pincode.neighbourhoods",
  // A pincode ops add to the service area, unserved, in one of our cities.
  "pincode.add",
  "pincode.delete",
  // A served pincode paused, taking no new clients for a while, and the pause taken off; a launch scheduled for a later
  // day, and one cancelled (docs/decisions/0221-launches-scheduled-paused-and-checked.md).
  "pincode.pause",
  "pincode.resume",
  "launch.schedule",
  "launch.cancel",
  // Our cities, their GST registrations, and the rules and prices a city sets apart from the national ones
  // (docs/decisions/0198-cities-as-data.md).
  "city.add",
  "city.change",
  // A zone that groups cities, which a role may be given in (docs/decisions/0109-console-departments-and-access.md).
  "zone.add",
  "zone.rename",
  "zone.delete",
  "city.rename",
  "city.delete",
  "gst_registration.set",
  "gst_registration.remove",
  "city_rule.set",
  "city_rule.clear",
  "city_price.set",
  "city_price.withdraw",
  // The days no visit is offered, which the runbook's SQL set before (docs/decisions/0088-every-policy-in-the-console.md).
  "blackout.add",
  "blackout.remove",
  // The services clients book (docs/decisions/0085-services-ops-can-edit.md): one added to a kind, renamed, described,
  // given another length, a kind's put in another order, one retired from a day, and one offered again.
  "service.add",
  "service.rename",
  "service.describe",
  "service.length",
  "service.reorder",
  "service.retire",
  "service.restore",
  // Add-ons (docs/decisions/0431-add-ons.md): one added with its first price, one changed, and how long it adds to one
  // service.
  "add_on.add",
  "add_on.change",
  "add_on.visit_minutes",
  // Packages (docs/decisions/0211-packages.md): one added, changed, put in another order or deleted, and the package
  // ops put a client on.
  "package.add",
  "package.change",
  "package.reorder",
  "package.delete",
  "client.package",
  // Ops putting a client's service-visit credits right by hand (docs/decisions/0068-a-paid-hold-is-kept.md).
  "credit.adjust",
  // Ops calling a client about a move they had not heard of (docs/decisions/0069-dispatch-under-concurrency.md).
  "dispatch.client_told",
  // Ops moving a visit the technician had checked in at, which clears their check-in.
  "dispatch.check_in_cleared",
  // Ops moving a visit on the board, to another technician, day or window, with why.
  "dispatch.move",
  // A move to another day ops asked the client to confirm, and one they took back; the client's acceptance is
  // visit.move_accepted (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md).
  "dispatch.move_proposed",
  "dispatch.proposal_withdrawn",
  // The consumables ops keep and what each service is expected to use, the job sheet the technician
  // app reads, and the stock in each kit and the central store (docs/decisions/0087-consumables-and-stock.md).
  "consumable.add",
  "consumable.change",
  "consumable.retire",
  "consumable.restore",
  // One added by mistake, deleted before any stock of it moved or a job used it.
  "consumable.delete",
  "consumable.usage",
  "job_sheet.set",
  // A hair system marked failed by ops, or its failure taken back (docs/decisions/0273-why-a-hair-system-failed.md).
  "piece.failed",
  "piece.failure_undone",
  "stock.receive",
  "stock.transfer",
  "stock.count",
  "stock.write_off",
  "stock.place_add",
  "stock.place_change",
  "stock.send",
  "stock.receive_transfer",
  "stock.send_back",
  "stock.label",
  "stock.hand_back",
  // Technicians' tools, the templates their kits are filled from, and what they are sent
  // (docs/decisions/0378-tools-and-kits.md).
  "tool.add",
  "tool.change",
  "tool.repair",
  "tool.repaired",
  "tool.lost",
  "tool.found",
  "tool.retire",
  "tool.check",
  "kit_template.add",
  "kit_template.change",
  "kit_template.delete",
  "kit.issue",
  "items.send",
  "items.receive",
  "items.found",
  "items.lost",
  "items.request",
  "items.cancel",
  "items.restore",
  "items.decline",
  // Suppliers and what each supplies (docs/decisions/0165-suppliers.md).
  "supplier.add",
  "supplier.change",
  "supplier.retire",
  "supplier.restore",
  "supplier.item_set",
  "supplier.item_remove",
  // Purchase orders (docs/decisions/0166-purchase-orders.md), and what each says of us.
  "purchase_order.letterhead_set",
  "purchase_order.draft",
  "purchase_order.approve",
  "purchase_order.send",
  "purchase_order.cancel",
  "purchase_order.receive",
  "purchase_order.close",
  "purchase_order.deliver_to",
  "supplier_claim.send",
  "supplier_claim.withdraw",
  "supplier_claim.decide",
  "piece_return.claim",
  "piece_return.write_off",
  "custom_order.raise",
  "custom_order.cancel",
  "custom_order.refund",
  // A custom order's payment, or its refund, made outside Razorpay and recorded by ops.
  "custom_order.payment_record",
  "custom_order.refund_record",
  "payment.refund",
  // A payment's or a custom order's refund Razorpay gave no answer to: it may have been made all the same.
  "payment.refund_unanswered",
  "payment.upi_record",
  // A one visit's payment link sent again, where nothing went: paid, closed, refused, or a number not to be texted.
  "payment.link_not_sent",
  "plan_line.approve",
  "plan_line.reject",
  "demand_event.add",
  "demand_event.remove",
  "demand_event.restore",
  "count_task.start",
  "count_task.count",
  "count_task.recount",
  "count_task.sign_off",
  "consumable.count_class",
  "recall.raise",
  "recall.close",
  // Whose a task on the Tasks board is, a visit left partly done that ops closed without a follow-up, and an address
  // a client gave ops on the phone (docs/decisions/0092-task-owners.md).
  "task.assign",
  "task.hand_back",
  "task.close",
  // A task ops wrote themselves, and one marked done (docs/decisions/0302-tasks-written-by-hand.md).
  "task.write",
  "task.done",
  "task.snooze",
  "task.unsnooze",
  "address.given_to_ops",
  // An alert on Tasks' "Needs a hand" marked done, and the message, lead or CRM erasure it gave up on sent again.
  "alert.resolve",
  "alert.send_again",
  // A hold ops made and let go, since its booking could not go ahead; and a held booking's payment link Razorpay was
  // asked to text again.
  "booking.give_back",
  "booking.link_resend",
  // A visit ops booked for a client from the console: its slot held, and booked at once or sent a payment link. One
  // they cancelled for the client, and one they closed by hand whose technician's phone was lost.
  "visit.book",
  "visit.move",
  "visit.cancel",
  "visit.close",
  "visit.checkin_waive",
  "visit.lost_reason",
  // A landed step ops sent back to the technician (docs/decisions/0246-closed-and-sent-back.md). The entry names the
  // visit and the step, never a word of why.
  "visit.step_send_back",
  "visit.move_accepted",
  // Ops correcting a client's hair profile, which keeps every version (docs/decisions/0106-a-clients-hair-profile.md).
  // The entry names the client and the version, never a word of the profile.
  "hair_profile.correct",
  // Staff's notes on a client: one written, in the place of another or not, and one taken off. The entry names the
  // client and the note, never a word of it.
  "staff_note.write",
  "staff_note.take_off",
  "staff_note.restore",
  // A client's alerts, which technicians see before they start: one raised by staff, and one taken off. The entry
  // names the client and the alert, never a word of it.
  "client_alert.raise",
  "client_alert.take_off",
  "client_alert.restore",
  // Discount codes (docs/decisions/0108-discount-codes.md): ops making codes, switching one off, and entering one on
  // a client's visit or taking it off.
  "discount_code.make",
  "discount_code.switch_off",
  "discount_code.switch_on",
  // One made by mistake, deleted before any booking took it.
  "discount_code.delete",
  "discount_code.change",
  "discount_code.apply",
  "discount_code.remove",
  "discount_code.restore",
  // The Staff list: a member of staff added or changed, the list enforced or not, and a service token let in or
  // taken off.
  "staff.set",
  "staff.mobile",
  "staff.enforce",
  "staff.token_add",
  "staff.token_remove",
  // A member of staff taken off the list, with their roles.
  "staff.delete",
  // Roles (docs/decisions/0335-roles.md): one of the business's own added, changed or deleted, and a role given to a
  // member of staff at a place, or taken back.
  "role.add",
  "role.change",
  "role.delete",
  "staff.role_give",
  "staff.role_take",
  // The switch (docs/decisions/0337-the-switch.md): roles take over from grants, with the roles given at the switch
  // and access control turned on; or, within a week, grants decide again.
  "access.roles_use",
  "access.roles_back",
  // The WhatsApp flows (docs/decisions/0436-flows-as-data.md): a flow's draft kept, taken back, or put in force.
  "flow.add",
  "flow.copy",
  "flow.rename",
  "flow.delete",
  "flow.draft",
  "flow.discard",
  "flow.off",
  "flow.on",
  "flow.publish",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
