# Feature: Session Prep Packet

A person can prepare a bounded summary of a chosen journal window for a conversation.
The packet names active parts, their recorded stance labels, parts that appeared together,
and open curiosity prompts. Its provenance says how many entries it draws from and that
transcripts, audio and conversation text are excluded. Stance labels describe observations;
they do not score progress or imply that a later stance is better.

GOO-612 provides the pure generator and Markdown rendering. Its explicit structured result
also supports a future PDF renderer. A complete empty window is valid; incomplete, failed,
truncated or differently scoped reads must not yield a packet. All supplied summaries remain
visible; a large set must not silently become a top-N list.

The data-loading, preview and sharing UI belongs to GOO-614. Hosted sharing requires the
separate grant work. The user must see exactly what will be shared before authorizing it.
