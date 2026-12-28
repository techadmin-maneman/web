// What the tables of the flows of messages, and of the words given their messages, are for, in a line each (./schema-purposes.ts holds the rest).

export const FLOW_PURPOSES = {
  flows: "Each flow of messages to clients: whether it is on, and what of it is locked (ADR 0436, ADR 0437).",
  flow_versions:
    "Each version of a flow: what starts it, whom it is for, when they leave it, and its steps; the newest that came into force is run, and one that has not is the draft (ADR 0436, ADR 0440).",
  flow_runs:
    "Each person's way through a flow: what started it and what it is about, the instant its waits count from, the step it stands at and the one it left, and how it ended (ADR 0439, ADR 0440).",
  flow_events:
    "What changed about a person that may move them in a flow, kept until their runs are looked at (ADR 0440).",
  flow_steps_done:
    "Each step a run has done or waits on, once: what it came to, what it made, and when the run goes on without a result (ADR 0439).",
  message_wordings:
    "Each set of new words ops give a WhatsApp message: its number, its name at WhatsApp, and who approved it and when (ADR 0442).",
  message_wording_texts:
    "Those words in English and in Hindi: who gave them, and where WhatsApp stands on them (ADR 0442).",
  flow_messages:
    "Each message ops wrote themselves for a flow: its name, what kind it is, and what it was copied from; its words are in message_wordings.",
  call_wordings:
    "Each version of what a flow's call says and finds out, how often it tries and how long it waits, and who approved it.",
  calls:
    "Each AI call a flow makes, and each made to us once it is over: its tries, what it came to, what was said, the note, the answers asked for, how it was scored and how it stands after its reviews; no recording and no number (ADR 0441, ADR 0465, ADR 0470).",
  calls_to_us:
    "Each call to us the calling provider told of, with the number it came from until it is over and read; then its ID, and when a caller on no record said no to messages, for some days, so that it is never kept twice (ADR 0470, ADR 0475).",
  late_yeses:
    "The time somebody last said yes to on a call and was told WhatsApp will confirm, as our answer could wait no longer: Care's task where nothing came of it (ADR 0476).",
  call_rules:
    "What ops set for the calls made to us: whom one is passed to, the number the assistant answers, and what it says while Care are away (ADR 0470).",
  call_stops:
    "Each time someone asked us not to call them, which stands until they agree anew to be contacted, inside WhatsApp (ADR 0441).",
  library_items:
    "Each item of the call library: its name, its role, who last checked it and whether it is retired; one is our own, made by itself (ADR 0454).",
  library_versions:
    "Each version of a library item: its text, the file it was read from, and whether it is the one in use (ADR 0454).",
  library_files:
    "Each file uploaded to the call library, kept in the LIBRARY bucket under its ID, and when its original was deleted (ADR 0454).",
  call_agents:
    "The calling provider's agent for each kind of call: its ID there, the version calls go by, what that was made from, and how far a change to it has got (ADR 0457).",
  call_agent_edits:
    "What somebody changed of an agent at the calling provider, kept to read once ours was put back (ADR 0457).",
  call_asks:
    "Each time a call waited for Growth to say whether a number nobody has proved may be rung, how that ended and who decided (ADR 0446).",
  call_reviews:
    "What a team said of a call's score, each kept: agreed, a line or the rules changed, or a note (ADR 0465).",
  call_tallies:
    "What the weeks count of a call whose person was erased: its kind, day, city, score and cost, and nothing of whose it was (ADR 0465).",
  call_callers:
    "Each caller to try a kind of call with, one that came ready or one kept from a real call: what to say and when it goes well, naming nobody (ADR 0465, ADR 0467).",
  call_tries:
    "Each test call of a kind with one caller, on a phone of our own: the version it was rung on, where it stands, what was said and how it was scored; no client and no number (ADR 0467).",
  call_kinds: "Each kind of AI call: its name, the team that reviews its calls, and whether it is retired (ADR 0453).",
  call_kind_versions:
    "Each version of a kind of call: what it says, finds out and is told, how its calls are scored, and who approved it; the newest approved is the one calls go by (ADR 0453).",
} as const;
