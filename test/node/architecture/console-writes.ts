// Every write the console can make, and what is asked before it (packages/ui/asks.ts): an act, or why it asks nothing.
// ./ask-first.test.ts reads the console's clients, so a write that is new, or gone, fails there until it is listed here.

import type { Act } from "../../../packages/ui/asks.ts";

/** Why a write asks nothing first. */
export const NEITHER = {
  undo: "it has Undo",
  changed: "it adds or changes a record, and is changed again where it reads",
  form: "a form its act opened, of several boxes, whose button names what it does; what it makes can be cancelled",
  told: "it writes down what a person counted or was told",
  ticket: "the owner's list leaves it out by name",
  repeats: "a form its act opened, whose button repeats the act; no client is messaged, no money or stock moves",
  leave: "one press on a request, which moves no visit, money or stock, and has a way on",
  silent: "one press that rings nobody",
  ticked: "a to-do ticked, which changes nothing else",
  again: "done again by the same control",
  read: "what is written is itself read before it is sent",
  drawer: "its own drawer is the question",
  back: "put back from its own list",
  due: "it sends again what was due and never went",
  spend: "a spend entry, whose Undo is still to come",
  test: "a test call, which rings our own staff",
  terms: "it only reads what the act would do",
} as const;

type What = Act | keyof typeof NEITHER;

/**
 * What one write does: one thing, one for each answer it takes, or one for each file that sends it. Where its client
 * types the answer, the answers here are all that type allows.
 */
type Write =
  | { readonly always: What }
  | { readonly answers: Readonly<Record<string, What>> }
  | { readonly files: Readonly<Record<string, What>> };

const always = (what: What, calls: string): [string, Write][] =>
  calls
    .trim()
    .split(/\s+/)
    .map((call) => [call, { always: what }]);

const APART: Readonly<Record<string, Write>> = {
  "api.decideRemedy": { answers: { approve: "free-visits.approve", decline: "free-visits.decline" } },
  "areasApi.setServiceArea": { answers: { serve: "area.serve", stop: "area.stop", rest: "changed" } },
  "citiesApi.changeCity": { answers: { "switched off": "city.close", rest: "changed" } },
  "deletionRequestsApi.decideDeletion": {
    answers: {
      delete: "client.erase",
      reject: "deletion.keep",
    },
  },
  "kindsApi.change": {
    files: {
      "call-kinds/ChangedOutside.tsx": "call-kind.use-outside",
      "call-kinds/EditKind.tsx": "call-kind.remove-line",
    },
  },
  "kitsApi.settle": { answers: { back: "stock.back", lost: "stock.lost" } },
  "libraryApi.set": { answers: { "out of Prices": "library.out-of-prices", rest: "changed" } },
  "numberChangesApi.decideNumberChange": {
    answers: {
      confirm: "number-change.approve",
      reject: "repeats",
    },
  },
  "paymentsApi.decideNoShow": {
    answers: {
      charged: "no-show.charge",
      waived: "no-show.waive",
    },
  },
  "paymentsApi.ruleOnDispute": {
    answers: {
      refunded: "dispute.refund",
      upheld: "ticket",
    },
  },
  "purchasingApi.draftOrder": { files: { "purchasing/DraftOrder.tsx": "form", "stock/send-run.ts": "stock.send" } },
  "referralsApi.decideReferral": {
    answers: {
      approve: "ticket",
      reject: "referral.refuse",
    },
  },
  "stockApi.receiveTransfer": { answers: { short: "stock.lost", whole: "told" } },
  "stockApi.recordTransfer": { files: { "stock/StockForm.tsx": "stock.record", "stock/send-run.ts": "stock.send" } },
  "tasksApi.closeTask": { answers: { "a failed refund's": "refund.leave", rest: "repeats" } },
  "tasksApi.decideAsk": { answers: { call: "call.allow", dont_call: "silent" } },
};

export const WRITES: ReadonlyMap<string, Write> = new Map([
  ...Object.entries(APART),
  ...always("access.switch", "staffApi.setEnforcement"),
  ...always("area.delete", "areasApi.deletePincode"),
  ...always("area.serve", "areasApi.launch"),
  ...always("call-kind.discard", "kindsApi.discard"),
  ...always("call-kind.go-back", "kindsApi.goBack"),
  ...always("call-kind.retire", "kindsApi.retire"),
  ...always("campaign-link.delete", "campaignLinksApi.remove"),
  ...always("campaign-link.retire", "campaignLinksApi.retire"),
  ...always("care.move-all", "careApi.moveAllClients"),
  ...always("city.delete", "citiesApi.deleteCity"),
  ...always("claim.send", "purchasingApi.sendClaim"),
  ...always("claim.withdraw", "purchasingApi.withdrawClaim"),
  ...always("client.erase", "clientsApi.eraseClient"),
  ...always("client.second-number", "clientsApi.removeSecondNumber"),
  ...always("client.stop-sharing", "clientsApi.stopSharing"),
  ...always("cohort.send", "cohortsApi.send leadGroupsApi.send"),
  ...always("custom-order.cancel", "clientsApi.cancelCustomOrder"),
  ...always("custom-order.record-payment", "clientsApi.recordCustomOrderPayment"),
  ...always("custom-order.record-refund", "clientsApi.refundCustomOrderByHand"),
  ...always("custom-order.refund", "clientsApi.refundCustomOrder"),
  ...always("discount-code.delete", "discountCodesApi.deleteDiscountCode"),
  ...always("free-visits.adjust", "clientsApi.adjustCredits"),
  ...always("free-visits.give", "careApi.giveRemedy"),
  ...always("gst-registration.remove", "citiesApi.removeGstRegistration"),
  ...always("hold.release", "clientsApi.letHeldBookingGo"),
  ...always("item.delete", "itemsApi.deleteConsumable"),
  ...always("kit-template.delete", "kitsApi.deleteTemplate"),
  ...always("kit.send", "kitsApi.send"),
  ...always("launch.cancel", "areasApi.cancelLaunch"),
  ...always("library.go-back", "libraryApi.goBack"),
  ...always("library.retire", "libraryApi.retire"),
  ...always(
    "link.send",
    "clientsApi.sendAdvanceLink clientsApi.sendCustomOrderLink clientsApi.sendHeldLink tasksApi.resendPaymentLink",
  ),
  ...always("order.approve", "purchasingApi.approveOrder"),
  ...always("order.cancel", "purchasingApi.cancelOrder"),
  ...always("order.close-short", "purchasingApi.closeOrder"),
  ...always("order.send", "purchasingApi.sendOrder"),
  ...always("package.delete", "packagesApi.remove"),
  ...always("partner.record-payout", "partnerCommissionApi.recordPartnerPayout"),
  ...always("pay-grade.delete", "technicianPayApi.deletePayGrade"),
  ...always("pay.send", "technicianPayApi.sendToPayroll"),
  ...always("payment.refund", "clientsApi.refundPayment"),
  ...always("payout.delete", "partnerCommissionApi.deletePartnerPayout"),
  ...always("qc-point.delete", "qcPointsApi.delete"),
  ...always("quick-reply.retire", "careApi.retireQuickReply"),
  ...always("recall.close", "qualityApi.closeRecall"),
  ...always("recall.raise", "qualityApi.raiseRecall"),
  ...always("returned-patch.claim", "purchasingApi.claimReturned"),
  ...always("returned-patch.write-off", "purchasingApi.writeOffReturned"),
  ...always("role.delete", "rolesApi.deleteRole"),
  ...always("role.take", "rolesApi.takeRole"),
  ...always("service-token.remove", "staffApi.removeServiceToken"),
  ...always("sos.handled", "api.sosHandled"),
  ...always("staff.remove", "staffApi.deleteStaff"),
  ...always("stock.back", "stockApi.sendBack"),
  ...always("stock.count", "countsApi.askRecount countsApi.recordCounts countsApi.signOff"),
  ...always("stock.record", "stockApi.recordCount stockApi.recordDelivery stockApi.recordWriteOff"),
  ...always("stock.upload", "stockApi.recordMovements"),
  ...always("supply-plan.approve", "supplyPlanApi.approveLine"),
  ...always("technician.delete", "techniciansApi.deleteTechnician"),
  ...always("technician.revoke-phone", "techniciansApi.revokeDevice"),
  ...always("technician.switch-off", "techniciansApi.switchOff"),
  ...always("tool.move", "toolsApi.moveTool"),
  ...always("tool.write-off", "toolsApi.loseTool toolsApi.retireTool"),
  ...always("visit.call-off", "clientsApi.cancelVisit"),
  ...always("visit.close", "clientsApi.closeVisit"),
  ...always("visit.move", "dispatchApi.assign dispatchApi.move dispatchApi.propose"),
  ...always("visit.record-upi", "tasksApi.recordUpiPayment"),
  ...always("words.publish", "wordsApi.publishWords"),
  ...always("zone.delete", "citiesApi.deleteZone"),

  ...always(
    "undo",
    `careApi.deleteLeave careApi.restoreLeave citiesApi.withdrawPrice clientsApi.removeVisitCode
     clientsApi.restoreClientAlert clientsApi.restoreStaffNote clientsApi.restoreVisitCode
     clientsApi.takeOffClientAlert clientsApi.takeOffStaffNote clientsApi.untag clientsApi.putTagBack
     discountCodesApi.switchOffDiscountCode discountCodesApi.switchOnDiscountCode itemsApi.restoreConsumable
     itemsApi.retireConsumable packagesApi.restore packagesApi.retire pricesApi.withdrawPrice referralsApi.pausePartner
     settingsApi.removeBlackouts settingsApi.restoreBlackouts settingsApi.withdrawSlotTimes
     suppliersApi.removeSupplierItem suppliersApi.restoreSupplier suppliersApi.retireSupplier
     supplyPlanApi.removeDemandEvent supplyPlanApi.restoreDemandEvent techniciansApi.cancelLeave
     techniciansApi.restoreLeave`,
  ),
  ...always(
    "changed",
    `areasApi.addFromDirectory areasApi.addPincode callRulesApi.set callsApi.keepCaller callsApi.note callsApi.review
     campaignLinksApi.add careApi.addLeave careApi.addQuickReply careApi.changeQuickReply careApi.linkChat
     careApi.moveCarePerson careApi.notAClient careApi.noteChat careApi.setCareName careApi.setDaysOff careApi.setOnShift
     citiesApi.addCity citiesApi.addGstRegistration citiesApi.addPrice citiesApi.addZone
     citiesApi.removeRule citiesApi.renameZone citiesApi.setRule clientsApi.attachInvite clientsApi.correctHairProfile
     clientsApi.enterVisitCode clientsApi.leadFromCall clientsApi.logCall clientsApi.raiseClientAlert clientsApi.rename
     clientsApi.saveGivenAddress clientsApi.setBirthYear clientsApi.setCity clientsApi.setCurrentPatch
     clientsApi.setHeardFrom clientsApi.setLostReason clientsApi.setPackage clientsApi.setServiceEvery
     clientsApi.tagToLink clientsApi.undoPieceFailure clientsApi.writeStaffNote countsApi.setCountClass
     countsApi.startCount discountCodesApi.changeDiscountCode discountCodesApi.makeDiscountCodes itemsApi.addConsumable
     itemsApi.addHairSystem itemsApi.changeConsumable itemsApi.setServiceUsage kindsApi.add kitsApi.addTemplate
     kitsApi.changeTemplate leadsApi.logContact leadsApi.moveTo libraryApi.add libraryApi.check packagesApi.add
     packagesApi.addHairSystem packagesApi.change packagesApi.order pricesApi.addAddOn pricesApi.changeAddOn
     pricesApi.correctPrice pricesApi.describeService pricesApi.renameService pricesApi.setAddOnVisitMinutes
     pricesApi.setPrice pricesApi.setServiceLength pricesApi.setStandardCost purchasingApi.moveDelivery
     purchasingApi.setLetterhead qcPointsApi.add qcPointsApi.change referralsApi.addPartner referralsApi.changePartner
     rolesApi.addRole rolesApi.changeRole rolesApi.giveRole settingsApi.addBlackouts settingsApi.setChecklist
     settingsApi.setFailureReasons settingsApi.setLostReasons settingsApi.setNotFittedReasons
     settingsApi.setPartialReasons settingsApi.setSetting settingsApi.setSlotTimes staffApi.addServiceToken
     staffApi.saveMobile staffApi.saveStaff stockApi.addStockPlace stockApi.addUnits stockApi.changeStockPlace
     suppliersApi.addSupplier suppliersApi.addSupplierItems suppliersApi.changeSupplier suppliersApi.setSupplierItem
     supplyPlanApi.addDemandEvent targetsApi.removeTarget targetsApi.setTarget tasksApi.setTaskOwner tasksApi.writeTask
     technicianPayApi.addPayGrade technicianPayApi.renamePayGrade technicianPayApi.setPayGradeOf
     technicianPayApi.setPayRate techniciansApi.addTechnician techniciansApi.allowSignIn techniciansApi.changeTechnician
     techniciansApi.recordLeave techniciansApi.setHome techniciansApi.setHours techniciansApi.setRadius
     techniciansApi.switchOn toolsApi.addTools toolsApi.changeTool toolsApi.findTool wordsApi.setWord`,
  ),
  ...always("form", "areasApi.schedule clientsApi.bookVisit clientsApi.raiseCustomOrder"),
  ...always("told", "api.toldByPhone clientsApi.markPieceFailed purchasingApi.decideClaim purchasingApi.receive"),
  ...always(
    "repeats",
    "careApi.closeChat clientsApi.setLost dispatchApi.letIn dispatchApi.sendBack kitsApi.decline supplyPlanApi.rejectLine",
  ),
  ...always("leave", "tasksApi.decideLeave"),
  ...always("ticked", "tasksApi.markTaskDone tasksApi.resolveAlert"),
  ...always("again", "dispatchApi.withdrawProposal supplyPlanApi.draftPlan"),
  ...always("read", "careApi.raiseCityMatter careApi.replyChat grievancesApi.resolveGrievance"),
  ...always("drawer", "clientsApi.merge kindsApi.approve"),
  ...always(
    "back",
    `areasApi.pause careApi.unlinkChat kindsApi.restore libraryApi.replace libraryApi.restore tasksApi.snoozeTask
     tasksApi.unsnoozeTask`,
  ),
  ...always("due", "kindsApi.tryAgain tasksApi.sendAlertAgain"),
  ...always("spend", "spendApi.add spendApi.import spendApi.remove"),
  ...always("test", "kindsApi.ring"),
  ...always("terms", "clientsApi.cancelTerms"),
]);

/** Every one of its ticked rows asks in the rows' own panel. */
export const TICKED: readonly string[] = [
  "areas/Chosen.tsx",
  "campaign-links/CampaignLinksScreen.tsx",
  "care/QuickReplies.tsx",
  "discount-codes/CodesTable.tsx",
  "settings/QcPoints.tsx",
  "tasks/BulkActions.tsx",
];

/** Where an act is still sent with no question, each until it is built. */
export const LATER: readonly string[] = [
  "care/CareTeam.tsx: care.move-all",
  "care/Remedies.tsx: free-visits.approve",
  "care/Remedies.tsx: free-visits.decline",
  "care/Remedies.tsx: free-visits.give",
  "clients/CancelVisit.tsx: visit.call-off",
  "clients/CloseVisit.tsx: visit.close",
  "clients/CustomOrders.tsx: custom-order.refund",
  "clients/CustomOrders.tsx: link.send",
  "clients/HeldBooking.tsx: link.send",
  "clients/Payments.tsx: free-visits.adjust",
  "clients/RefundPayment.tsx: payment.refund",
  "clients/SendAdvance.tsx: link.send",
  "counts/CountTask.tsx: stock.count",
  "deletion-requests/DeletionsScreen.tsx: deletion.keep",
  "dispatch/useMove.ts: visit.move",
  "frame/SosBanner.tsx: sos.handled",
  "kit-templates/IssueKit.tsx: kit.send",
  "kit-templates/SendItems.tsx: kit.send",
  "number-changes/NumberChangesScreen.tsx: number-change.approve",
  "partner-commission/PayoutForm.tsx: partner.record-payout",
  "payments/Disputes.tsx: dispute.refund",
  "payments/NoShowsScreen.tsx: no-show.waive",
  "purchasing/ClaimSteps.tsx: claim.send",
  "purchasing/ClaimSteps.tsx: claim.withdraw",
  "purchasing/OrderActs.tsx: order.approve",
  "purchasing/OrderActs.tsx: order.send",
  "purchasing/OrderPanel.tsx: order.cancel",
  "purchasing/Receiving.tsx: order.close-short",
  "purchasing/ReturnedPieces.tsx: returned-patch.claim",
  "purchasing/ReturnedPieces.tsx: returned-patch.write-off",
  "quality/Recall.tsx: recall.close",
  "quality/Recall.tsx: recall.raise",
  "referrals/ReferralsScreen.tsx: referral.refuse",
  "stock/ReceivingDrawer.tsx: stock.lost",
  "stock/ToSend.tsx: stock.back",
  "stock/UploadMovements.tsx: stock.upload",
  "stock/send-run.ts: stock.send",
  "supply-plan/LineDrawer.tsx: supply-plan.approve",
  "tasks/AskDecision.tsx: call.allow",
  "tasks/CloseTask.tsx: refund.leave",
  "tasks/PaymentLinkActions.tsx: link.send",
  "tasks/RemedyDecision.tsx: free-visits.approve",
  "tasks/RemedyDecision.tsx: free-visits.decline",
  "tasks/UpiPaymentAction.tsx: visit.record-upi",
  "technician-pay/SendToPayroll.tsx: pay.send",
  "technicians/KitPanels.tsx: stock.back",
  "technicians/KitPanels.tsx: stock.lost",
  "technicians/TechnicianSwitch.tsx: technician.switch-off",
  "tools/ToolDrawer.tsx: tool.write-off",
  "tools/ToolForms.tsx: tool.move",
];
