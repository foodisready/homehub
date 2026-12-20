import { HttpClient } from '@angular/common/http';
import { Component, inject, signal, computed, input, output, ViewChild, ElementRef, AfterViewChecked, AfterViewInit, NgZone, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { AiWarmupService } from '../../core/services/ai-warmup.service';
import { ChatHistory, type ActionTaken, type ChatEntry, type ChatOffer, type DoorOffer, type HelpLink } from './chat-history';

import { suggest, type ChatNames, type Chip } from './chat-suggest';
import { actionLabel, replyLang } from './action-label';
import { listOf, tableOf, taggedActions, LIST_TOOL, TABLE_TOOL } from './answer-table';
import { MIC_ORDER, canListen, canSpeak, defaultMicLang, hasVoiceFor, listenOnce, primeSpeech, sayAloud, stopSpeaking, type MicLang } from './speech';

/** "Don't show again" on the Claude hint: this browser only. */
const HINT_OFF_KEY = 'homehub.chat.claudeHint';
/** Commands this person used lately, offered when the box is empty: this browser only. */
const RECENT_KEY = 'homehub.chat.recent';
const MAX_RECENT = 8;
/** A yes or no on its own, kept out of the recent commands (saved there before 0.3.52). */
const ANSWER = /^(?:yes|yeah|yep|ok(?:ay)?|sure|no|nope|có|co|dạ|da|vâng|vang|phải|phai|phẩy|đúng(?: rồi)?|không|khong|係|系|好|是|對|对|嗯|得|唔係|唔好|不是|不要)[.!。！]?$/i;
/** Device states change: the names are fetched again when they're older than this. */
const NAMES_STALE_MS = 30_000;
/** The wall panel's 🎤 language: this tablet's own choice. */
const MIC_KEY = 'homehub.wall.micLang';
/** Chat's "Read aloud": this device's own choice, off until turned on. The wall's is its own (wall-frame). */
const ALOUD_KEY = 'homehub.chat.readAloud';
const LANG_NAME = { en: 'English', yue: 'Cantonese', zh: 'Mandarin', vi: 'Vietnamese' } as const;
/** A shared screen: the wall panel's conversation is cleared after this long untouched. */
const PANEL_IDLE_MS = 2 * 60_000;


@Component({
  selector: 'app-chat',
  standalone: true,
  host: { '[class.panel]': 'panel()' },
  imports: [FormsModule, RouterLink],
  // HttpClient not needed — uses native fetch() for SSE streaming
  styles: [`
    /* The wall display's Ask HomeHub panel: fills its side panel, bigger, read from a step back. */
    :host(.panel) { display: flex; flex-direction: column; height: 100%; }
    :host(.panel) .page { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 1rem 1.1rem 1.1rem; max-width: none; margin: 0; }
    :host(.panel) .topbar { margin-bottom: 0.8rem; }
    :host(.panel) .chat-wrap { flex: 1; height: auto; min-height: 0; }
    :host(.panel) .bubble { font-size: 1.15rem; }
    :host(.panel) .suggestion-btn, :host(.panel) .typing-chip { font-size: 1.02rem; padding: 0.65rem 1rem; }
    :host(.panel) .input-row input { font-size: 1.15rem; min-height: 3.3rem; }
    :host(.panel) .btn-send { min-height: 3.3rem; padding: 0 1.3rem; font-size: 1.05rem; }
    .close-btn { background: var(--surface); border: 1px solid var(--border); color: var(--text); border-radius: 50%; width: 3rem; height: 3rem; font-size: 1.2rem; padding: 0; flex: none; }
    .mic { width: 3.3rem; min-height: 3.3rem; border-radius: 50%; border: 1px solid var(--border); background: var(--surface); color: var(--text); padding: 0; display: grid; place-items: center; flex: none; }
    .mic.on { background: var(--red); border-color: var(--red); color: #fff; animation: pulse 1.2s infinite; }
    .mic svg { width: 1.35rem; height: 1.35rem; }
    .mic-lang { flex: none; display: flex; }
    .mic-lang select { min-height: 3.3rem; border-radius: 12px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-weight: 600; font-size: 1rem; padding: 0 0.5rem; }
    @keyframes pulse { 50% { opacity: 0.7; } }
    .speak-tip { font-size: 0.85rem; color: var(--text-muted); margin: 0.45rem 0 0; }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1.5rem;
    }
    .topbar h1 { font-size: 1.4rem; font-weight: 700; }
    .back-link { color: var(--text-muted); font-size: 0.9rem; }
    .back-link:hover { color: var(--text); }

    .chat-wrap {
      display: flex;
      flex-direction: column;
      /* Until fit() measures it: the menu can wrap to two rows, so this is only a guess. */
      height: calc(100dvh - 160px);
      min-height: 300px;
    }

    .messages {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 1rem;
      padding-bottom: 0.5rem;
    }

    .bubble-row {
      display: flex;
      gap: 0.75rem;
      align-items: flex-start;
    }
    .bubble-row.user { flex-direction: row-reverse; }

    .avatar {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
      font-weight: 700;
    }
    .avatar-user      { background: var(--accent); color: #fff; }
    .avatar-assistant { background: var(--surface); color: var(--text-muted); border: 1px solid var(--border); }

    /* The column takes the width, not the bubble: 75% of a column already shrunk to its text
       squeezed short messages onto two lines ("Y / es", "熄廚 / 房燈"). */
    .bubble-col { max-width: 78%; min-width: 0; }
    .bubble {
      max-width: 100%;
      padding: 0.65rem 0.95rem;
      border-radius: 1rem;
      font-size: 0.9rem;
      line-height: 1.55;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .bubble-user      { background: var(--accent); color: #fff; border-bottom-right-radius: 0.25rem; }
    .bubble-assistant { background: var(--surface); color: var(--text); border-bottom-left-radius: 0.25rem; }
    .bubble-error     { background: #450a0a; color: var(--red); }
    /* A price answer about several things, as a table (answer-table.ts). */
    .answer-table { border-collapse: collapse; white-space: normal; font-size: inherit; }
    .answer-table th, .answer-table td { text-align: left; padding: 0.2rem 0.9rem 0.2rem 0; vertical-align: top; }
    .answer-table th { color: var(--text-muted); font-weight: 600; font-size: 0.85em; border-bottom: 1px solid var(--border); }
    .answer-table tr + tr td { border-top: 1px solid var(--border); }
    .answer-table td:first-child { font-weight: 600; }
    .table-note { margin: 0.5rem 0 0; }
    .answer-list { margin: 0; padding-left: 1.2rem; white-space: normal; }
    .answer-list li + li { margin-top: 0.2rem; }
    .ticks { list-style: none; padding: 0; }
    .tick-row { display: flex; align-items: center; gap: 0.7rem; width: 100%; min-height: 2.5rem; padding: 0; background: none; color: inherit; text-align: left; font: inherit; }
    .tick-row .ring { width: 1.3rem; height: 1.3rem; flex: none; border-radius: 50%; border: 2px solid var(--text-muted); display: grid; place-items: center; font-size: 0.75rem; font-weight: 800; color: #fff; }
    .tick-row.got { color: var(--text-muted); text-decoration: line-through; }
    .tick-row.got .ring { background: var(--green); border-color: var(--green); }
    .table-title { margin: 0 0 0.45rem; }
    .bubble:has(.answer-table) { overflow-x: auto; }

    .answered { font-size:0.72rem; color:var(--text-muted); margin-top:0.3rem; display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; }
    .hear { background:none; border:1px solid var(--border); color:var(--text-muted); border-radius:999px; min-width:2rem; height:1.75rem; padding:0 0.5rem; font-size:0.8rem; line-height:1; cursor:pointer; }
    .hear.on { color:var(--accent); border-color:var(--accent); }
    .aloud.on { border-color: var(--accent); color: var(--accent); }
    .actions-list {
      margin-top: 0.4rem;
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }
    .action-chip {
      background: #0f2f1a;
      color: var(--green);
      border: 1px solid #14532d;
      border-radius: 999px;
      padding: 0.15rem 0.6rem;
      font-size: 0.72rem;
      font-weight: 500;
    }

    .typing {
      display: flex;
      gap: 5px;
      align-items: center;
      padding: 0.65rem 0.95rem;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--text-muted);
      animation: bounce 1.2s ease-in-out infinite;
    }
    .dot:nth-child(2) { animation-delay: 0.2s; }
    .dot:nth-child(3) { animation-delay: 0.4s; }
    @keyframes bounce {
      0%, 80%, 100% { transform: scale(0.7); opacity: 0.4; }
      40%           { transform: scale(1);   opacity: 1; }
    }

    .cursor {
      display: inline-block;
      animation: blink 1s step-end infinite;
      color: var(--accent);
      margin-left: 1px;
    }
    @keyframes blink { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }

    .input-row {
      display: flex;
      gap: 0.75rem;
      margin-top: 1rem;
    }
    .input-row input {
      flex: 1;
      font-size: 0.95rem;
    }
    .btn-send {
      background: var(--accent);
      color: #fff;
      font-weight: 600;
      padding: 0.5rem 1.25rem;
      white-space: nowrap;
    }
    .btn-send:hover:not(:disabled) { background: var(--accent-hover); }
    .btn-send:disabled { opacity: 0.5; cursor: not-allowed; }

    .suggestions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      margin-bottom: 1rem;
    }
    .suggestion-btn {
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--text-muted);
      font-size: 0.8rem;
      padding: 0.35rem 0.85rem;
      border-radius: 999px;
    }
    .suggestion-btn:hover { background: var(--bg); color: var(--text); border-color: var(--accent); }

    /* Suggestions while typing, above the box. One row, scrolled sideways, so the chat doesn't jump. */
    .typing-chips { display: flex; gap: 0.4rem; overflow-x: auto; margin-top: 0.6rem; padding-bottom: 2px; scrollbar-width: none; }
    .typing-chips::-webkit-scrollbar { display: none; }
    .typing-chip {
      flex: none; background: var(--surface); border: 1px solid var(--border); color: var(--text);
      border-radius: 999px; padding: 0.4rem 0.85rem; font-size: 0.85rem; white-space: nowrap;
      touch-action: manipulation;
    }
    .typing-chip.send { border-color: var(--accent); color: var(--accent); }
    .typing-chip:hover { border-color: var(--accent); }

    /* A help answer's buttons, and the questions to tap next. */
    .help-links { margin-top: 0.45rem; display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .help-link {
      display: inline-flex; align-items: center; gap: 0.3rem;
      background: var(--accent); color: #fff; border-radius: 999px;
      padding: 0.3rem 0.8rem; font-size: 0.8rem; font-weight: 600; text-decoration: none;
    }
    .help-link:hover { background: var(--accent-hover); color: #fff; }
    button.help-link { border: none; cursor: pointer; font-family: inherit; }
    button.help-link:disabled { opacity: 0.6; cursor: default; }
    button.help-link.secondary { background: transparent; color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
    .offer-note { font-size: 0.78rem; color: var(--text-muted); margin-top: 0.3rem; }
    .offer-note.err { color: var(--danger, #e5534b); }
    .next { margin-top: 0.45rem; display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .next .suggestion-btn { font-size: 0.78rem; padding: 0.3rem 0.75rem; }

    /* Claude could have done more: said once a day, never in the way. */
    .hint {
      margin-top: 0.5rem; border: 1px dashed var(--border); border-radius: 0.75rem;
      padding: 0.5rem 0.7rem; font-size: 0.8rem; color: var(--text-muted); line-height: 1.45;
    }
    .hint-row { display: flex; align-items: flex-start; gap: 0.5rem; }
    .hint-row span { flex: 1; }
    .hint button.link { background: none; border: none; color: var(--accent); padding: 0; font-size: 0.8rem; font-weight: 600; cursor: pointer; }
    .hint button.close { background: none; border: none; color: var(--text-muted); padding: 0 0.2rem; font-size: 0.9rem; line-height: 1; cursor: pointer; }
    .hint ul { margin: 0.45rem 0 0.4rem 1.1rem; padding: 0; }
    .hint li { margin: 0.15rem 0; }
    .hint .cost { margin: 0.3rem 0 0.5rem; }
  `],
  template: `
    <div class="page">

      <div class="topbar" [class.hh-sticky]="!panel()">
        <div style="display:flex; align-items:center; gap:1rem">
          <h1>{{ panel() ? 'Ask HomeHub' : 'Chat' }}</h1>
        </div>
        <div style="display:flex; align-items:center; gap:0.6rem">
          @if (speechOk) {
            <button class="suggestion-btn aloud" type="button" [class.on]="aloud()" [attr.aria-pressed]="aloud()" (click)="toggleAloud()"
              [title]="aloud() ? 'Answers are read aloud on this device. Tap to stop.' : 'Read each answer aloud on this device'">{{ aloud() ? '🔊 Reading aloud' : '🔈 Read aloud' }}</button>
          }
          @if (entries().length > 0) {
            <button class="suggestion-btn" type="button" (click)="newChat()" [disabled]="loading()">New chat</button>
          }
          @if (panel()) { <button class="close-btn" type="button" (click)="close()" aria-label="Close">✕</button> }
        </div>
      </div>

      <div class="chat-wrap" #chatWrap>

        <!-- Suggestions (only when history is empty) -->
        @if (entries().length === 0) {
          <div class="suggestions">
            @for (s of starters(); track s) {
              <button class="suggestion-btn" (click)="useSuggestion(s)">{{ s }}</button>
            }
          </div>
        }

        <!-- Messages -->
        <div class="messages" #messageList>
          @for (entry of entries(); track $index) {
            <div class="bubble-row" [class.user]="entry.role === 'user'">
              <div class="avatar" [class.avatar-user]="entry.role === 'user'" [class.avatar-assistant]="entry.role === 'assistant'">
                {{ entry.role === 'user' ? (userInitial()) : 'AI' }}
              </div>
              <div class="bubble-col">
                <div class="bubble" [class.bubble-user]="entry.role === 'user'" [class.bubble-assistant]="entry.role === 'assistant'" [class.bubble-error]="entry.error">@if (tableOf(entry.actions); as t) {@if (t.title) {<p class="table-title">{{ t.title }}</p>}<table class="answer-table"><thead><tr>@for (c of t.columns; track $index) {<th scope="col">{{ c }}</th>}</tr></thead><tbody>@for (row of t.rows; track $index) {<tr>@for (cell of row; track $index) {<td>{{ cell }}</td>}</tr>}</tbody></table>@if (t.note) {<p class="table-note">{{ t.note }}</p>}} @else if (listOf(entry.actions); as l) {@if (l.title) {<p class="table-title">{{ l.title }}</p>}@if (l.ids) {<ul class="answer-list ticks">@for (i of l.items; track $index) {<li><button type="button" class="tick-row" [class.got]="got().has(l.ids[$index])" [attr.aria-pressed]="got().has(l.ids[$index])" (click)="tickItem(l.ids[$index])"><span class="ring" aria-hidden="true">{{ got().has(l.ids[$index]) ? '✓' : '' }}</span>{{ i }}</button></li>}</ul>} @else {<ul class="answer-list">@for (i of l.items; track $index) {<li>{{ i }}</li>}</ul>}@if (l.note) {<p class="table-note">{{ l.note }}</p>}} @else {{{ entry.content }}}</div>
                @if (taggedActions(entry.actions).length) {
                  <div class="actions-list">
                    @for (a of taggedActions(entry.actions); track $index) {
                      <span class="action-chip">{{ actionLabel(a, entry) }}</span>
                    }
                  </div>
                }
                @if (entry.links?.length) {
                  <div class="help-links">
                    @for (l of entry.links!; track $index) {
                      <a class="help-link" [routerLink]="l.path" [queryParams]="l.query ?? null">{{ l.label }} ›</a>
                    }
                  </div>
                }
                @if (entry.offers?.length) {
                  <div class="help-links">
                    @for (o of doorOffers(entry); track o.deviceId) {
                      <button type="button" class="help-link" [disabled]="opening() === o.deviceId" (click)="openDoor(o, entry)">🚗 {{ o.label ?? 'Open ' + o.name }}</button>
                    }
                    <!-- Yes and No to "Should I…?": only under the latest answer, while it can still be answered. -->
                    @if ($last && !loading()) {
                      @for (c of choiceOffers(entry); track c) {
                        <button type="button" class="help-link" (click)="useSuggestion(c)">{{ c }}</button>
                      }
                      @for (a of answerOffers(entry); track $index) {
                        <button type="button" class="help-link" (click)="useSuggestion(a.yes)">{{ a.yes }}</button>
                        <button type="button" class="help-link secondary" (click)="useSuggestion(a.no)">{{ a.no }}</button>
                      }
                    }
                  </div>
                  @if (noteFor(entry); as n) { <div class="offer-note" [class.err]="n.failed" role="status">{{ n.text }}</div> }
                }
                @if (entry.hint && !hintOff()) {
                  <div class="hint">
                    <div class="hint-row">
                      <span>✨ With Claude, Chat can do more: set things up for you and understand more of what you say.
                        <button type="button" class="link" (click)="toggleHint($index)" [attr.aria-expanded]="hintOpen() === $index">{{ hintOpen() === $index ? 'Hide' : 'See how' }}</button></span>
                      <button type="button" class="close" (click)="hideHint()" aria-label="Don't show this again" title="Don't show this again">✕</button>
                    </div>
                    @if (hintOpen() === $index) {
                      <ul>
                        <li>Set up schedules, spoken reminders and daily check-ins by just asking, read back before anything is saved</li>
                        <li>Answer questions about your home: what happened last night, energy use, who gets told in an emergency</li>
                        <li>Understand far more of what you say, in English, Cantonese, Mandarin and Vietnamese, and answer in a second or two</li>
                      </ul>
                      <p class="cost">It uses your own Anthropic key: about $0.0003 a message, a few cents a month for a busy household, with a monthly limit you set.</p>
                      @if (entry.hint === 'admin') {
                        <a class="help-link" routerLink="/settings" [queryParams]="{ section: 'ai' }">Turn on Claude ›</a>
                      } @else {
                        <p>Only an admin can turn it on, in Settings → AI for Chat and voice.</p>
                      }
                    }
                  </div>
                }
                @if (entry.next?.length && $last && !loading()) {
                  <div class="next">
                    @for (q of entry.next!; track q) {
                      <button type="button" class="suggestion-btn" (click)="useSuggestion(q)">{{ q }}</button>
                    }
                  </div>
                }
                @if (entry.role === 'assistant' && !entry.error && (speechOk || entry.seconds !== undefined)) {
                  <div class="answered">
                    @if (speechOk && entry.content.trim()) {
                      <button type="button" class="hear" [class.on]="speakingAt() === $index" (click)="hear($index, entry.content)"
                        [attr.aria-label]="speakingAt() === $index ? 'Stop reading' : 'Read this aloud'">{{ speakingAt() === $index ? '■' : '🔊' }}</button>
                    }
                    @if (entry.seconds !== undefined) { <span>{{ answeredBy(entry) }} · {{ duration(entry.seconds) }}</span> }
                    @if (wrongSent().includes($index)) { <span role="status">· Thanks, saved to fix</span> }
                    @else if (wrongAt() !== $index) {
                      <button type="button" class="hear" (click)="openWrong($index)" aria-label="This answer is wrong" title="This answer is wrong">👎</button>
                    }
                  </div>
                  @if (wrongAt() === $index) {
                    <div style="display:flex;gap:0.4rem;align-items:center;margin-top:0.35rem;flex-wrap:wrap">
                      <input type="text" style="flex:1 1 12rem;min-width:0;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:0.4rem 0.6rem;font-size:0.85rem" [(ngModel)]="wrongMeant" maxlength="500" placeholder="What did you mean? (optional)" aria-label="What did you mean?" (keydown.enter)="sendWrong($index)" />
                      <button type="button" class="suggestion-btn" (click)="sendWrong($index)" [disabled]="wrongBusy()">Send</button>
                      <button type="button" class="suggestion-btn" (click)="wrongAt.set(null)">Cancel</button>
                    </div>
                  }
                  @if (noVoiceAt() === $index) {
                    <div class="answered" role="status">This device has no {{ langName(entry.content) }} voice to read it with. You can add one in the device’s speech or text-to-speech settings.</div>
                  }
                }
              </div>
            </div>
          }

          <!-- Typing / streaming indicator -->
          @if (loading()) {
            <div class="bubble-row">
              <div class="avatar avatar-assistant">AI</div>
              <div class="bubble bubble-assistant">
                @if (streamingText()) {
                  <span>{{ streamingText() }}</span><span class="cursor">▋</span>
                } @else {
                  <div class="typing">
                    <div class="dot"></div>
                    <div class="dot"></div>
                    <div class="dot"></div>
                  </div>
                }
                @if (waitingFor() === 'model' && elapsed() >= 2) {
                  <div class="answered">AI model{{ waitingModel() ? ' (' + waitingModel() + ')' : '' }} thinking · {{ duration(elapsed()) }}{{ warmup.loading() ? ' · slower while HomeHub loads its AI' : '' }}</div>
                }
              </div>
            </div>
          }
        </div>

        <!-- Suggestions while typing: a name fills the box, a whole command (⏎) is sent. -->
        @if (!loading() && chips().length) {
          <div class="typing-chips" role="list" aria-label="Suggestions">
            @for (c of chips(); track c.text) {
              <button type="button" role="listitem" class="typing-chip" [class.send]="c.send"
                      (mousedown)="$event.preventDefault()" (click)="useChip(c)"
                      [attr.aria-label]="c.send ? 'Send: ' + c.text : 'Fill in: ' + c.text">{{ c.label }}{{ c.send ? ' ⏎' : '' }}</button>
            }
          </div>
        }

        <!-- Input -->
        <div class="input-row">
          <input
            #chatInput
            type="text"
            placeholder="Ask anything — &quot;turn off all lights&quot;, &quot;what's on right now?&quot;…"
            [(ngModel)]="draft"
            (ngModelChange)="typed.set($event); touch()"
            (focus)="freshNames()"
            (keydown.enter)="send()"
            [disabled]="loading()" />
          @if (panel() && micOk) {
            <label class="mic-lang">
              <select [ngModel]="micLang()" (ngModelChange)="setMicLang($event)" aria-label="Listening language">
                @for (l of micOrder; track l) { <option [value]="l">{{ micName[l] }}</option> }
              </select>
            </label>
            <button type="button" class="mic" [class.on]="listening()" (click)="toggleMic()" [disabled]="loading()" [attr.aria-label]="listening() ? 'Stop listening' : 'Speak'">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
          }
          <button class="btn-send" (click)="send()" [disabled]="!draft.trim() || loading()">
            Send
          </button>
        </div>
        @if (panel()) {
          @if (micNote()) { <p class="speak-tip" role="status">{{ micNote() }}</p> }
          @else if (!micOk) { <p class="speak-tip">To speak, tap the box, then 🎤 on the keyboard.</p> }
        }

      </div>
    </div>
  `,
})
export class ChatComponent implements AfterViewInit, AfterViewChecked, OnDestroy {
  @ViewChild('messageList') private messageList!: ElementRef<HTMLDivElement>;
  @ViewChild('chatWrap') private chatWrap!: ElementRef<HTMLDivElement>;
  @ViewChild('chatInput') private chatInput?: ElementRef<HTMLInputElement>;
  /** Sent from the box or the Send button: put the cursor back when the reply is done. */
  private refocus = false;
  private resizeWatch?: ResizeObserver;
  private readonly onResize = () => this.fit();
  private readonly onFocusChange = () => requestAnimationFrame(() => this.fit());
  readonly warmup = inject(AiWarmupService);
  /** For 👎 (the rest uses fetch, for the answer's stream). */
  private readonly http = inject(HttpClient);

  /** The garage door being opened from a Chat button, and how it went. */
  readonly opening = signal<number | null>(null);
  readonly openNote = signal<{ deviceId: number; text: string; failed: boolean } | null>(null);
  private openCheck?: ReturnType<typeof setTimeout>;

  doorOffers(entry: ChatEntry): DoorOffer[] {
    return (entry.offers ?? []).filter((o): o is DoorOffer => o.kind === 'open-garage');
  }

  /** "Which speaker?": each room's button (nlp/offers.ts offerChoices). */
  choiceOffers(entry: ChatEntry): string[] {
    return (entry.offers ?? []).flatMap((o) => (o.kind === 'choices' ? o.choices : []));
  }

  answerOffers(entry: ChatEntry): Extract<ChatOffer, { kind: 'answer' }>[] {
    return (entry.offers ?? []).filter((o): o is Extract<ChatOffer, { kind: 'answer' }> => o.kind === 'answer');
  }

  /** How opening went, under the answer whose button it was. */
  noteFor(entry: ChatEntry): { text: string; failed: boolean } | null {
    const n = this.openNote();
    return n && this.doorOffers(entry).some((o) => o.deviceId === n.deviceId) ? n : null;
  }

  /**
   * A garage door opened with a tap, as its tile does: asked once more first, so a stray tap can't. Then
   * it's followed: the door takes about 25 seconds, after which HomeHub reads the opener (MerossDriver's
   * confirmAfterMs), and the note says whether it really opened, in the language of the conversation.
   */
  openDoor(o: DoorOffer, _entry: ChatEntry): void {
    // The words come with the button, in the message's language (HomeHub's message catalog).
    const words = o.status ?? {
      opening: `Opening ${o.name}…`, open: `✓ ${o.name} is open ({at}).`, notOpen: `${o.name} didn't open. Check it, or use its tile on the dashboard.`,
      unknown: `Sent. Check ${o.name}'s tile to see that it opened.`, unreached: `Couldn't reach ${o.name}. Try its tile on the dashboard.`,
    };
    if (this.opening() !== null || !confirm(o.confirm ?? `Open ${o.name}?`)) return;
    this.opening.set(o.deviceId);
    this.openNote.set(null);
    clearTimeout(this.openCheck);
    this.http.post(`/api/devices/${o.deviceId}/on`, {}).subscribe({
      next: () => {
        this.openNote.set({ deviceId: o.deviceId, text: words.opening, failed: false });
        this.openCheck = setTimeout(() => this.http.get<{ state?: boolean }>(`/api/devices/${o.deviceId}`).subscribe({
          next: (d) => {
            this.opening.set(null);
            const at = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            this.openNote.set(d.state === true
              ? { deviceId: o.deviceId, text: words.open.replace('{at}', at), failed: false }
              : { deviceId: o.deviceId, text: words.notOpen, failed: true });
          },
          error: () => { this.opening.set(null); this.openNote.set({ deviceId: o.deviceId, text: words.unknown, failed: false }); },
        }), DOOR_CHECK_MS);
      },
      error: (err) => {
        this.opening.set(null);
        this.openNote.set({ deviceId: o.deviceId, text: err?.status === 404 ? `${o.name} isn't in HomeHub any more.` : err?.error?.error ?? words.unreached, failed: true });
      },
    });
  }


  private readonly _loading      = signal(false);
  private readonly _streamingText = signal('');
  /** While waiting: who is answering, and for how many seconds so far. */
  readonly waitingFor = signal<'rules' | 'model' | null>(null);
  readonly waitingModel = signal('');
  readonly elapsed = signal(0);
  private ticker?: ReturnType<typeof setInterval>;
  private shouldScroll = false;

  readonly entries       = this.history.entries;
  readonly loading       = this._loading.asReadonly();
  readonly streamingText = this._streamingText.asReadonly();
  readonly userInitial   = computed(() => {
    const name = this.auth.user()?.name ?? '';
    return name.charAt(0).toUpperCase() || 'U';
  });

  draft = '';

  /** The wall display's Ask HomeHub panel (wall-frame): bigger, a ✕, its own 🎤, and cleared when left alone. */
  readonly panel = input(false);
  /** Read each answer aloud (the wall's "Speak answers"): the panel's switch, kept by the wall. */
  readonly speak = input(false);
  readonly speakChange = output<boolean>();
  readonly closed = output<void>();

  /** This browser can read aloud: the 🔊 on each answer and the Read aloud switch. */
  readonly speechOk = canSpeak();
  private readonly ownAloud = signal(((): boolean => { try { return localStorage.getItem(ALOUD_KEY) === 'on'; } catch { return false; } })());
  /** Each new answer read aloud: on the wall, its own setting; elsewhere this device's choice. Off until turned on. */
  readonly aloud = computed(() => (this.panel() ? this.speak() : this.ownAloud()));
  /** The answer being read now (its place in the chat), for its ■. */
  readonly speakingAt = signal<number | null>(null);
  /** An answer this device has no voice for, said under it. */
  readonly noVoiceAt = signal<number | null>(null);
  private reading = 0;

  /** The wall's own 🎤: only on a secure address with speech recognition. */
  readonly micOk = canListen();
  readonly micOrder = MIC_ORDER;
  /** Each language in its own words, as everywhere in HomeHub. The 粵 / 普 button was too small to read on a tablet (2026-12-12). */
  readonly micName: Record<MicLang, string> = { en: 'English', yue: '粵語', zh: '普通话', vi: 'Tiếng Việt' };
  /** Chosen on this device; until then, the language of this person's latest command, else the browser's. */
  private micChosen = ((): MicLang | null => {
    try { const v = localStorage.getItem(MIC_KEY) as MicLang | null; if (v && MIC_ORDER.includes(v)) return v; } catch { /* none */ }
    return null;
  })();
  readonly micLang = signal<MicLang>(this.micChosen ?? defaultMicLang());
  readonly listening = signal(false);
  readonly micNote = signal('');
  private stopMic: (() => void) | null = null;
  private lastActivity = Date.now();
  private idleCheck?: ReturnType<typeof setInterval>;

  /** In the panel: this person's recent commands first, then a few questions. */
  readonly starters = computed(() => this.panel()
    ? [...this.recentInLanguage().slice(0, 3), 'Which lights are on?', 'What’s the weather tomorrow?', 'How does SOS work?']
    : this.suggestions);

  close(): void {
    this.stopMic?.();
    this.quiet();
    this.closed.emit();
  }

  toggleAloud(): void {
    const on = !this.aloud();
    if (on) primeSpeech(); else this.quiet();
    if (this.panel()) { this.speakChange.emit(on); return; }
    this.ownAloud.set(on);
    try { localStorage.setItem(ALOUD_KEY, on ? 'on' : 'off'); } catch { /* this visit */ }
  }

  /** 🔊 on an answer: read it, or stop it when it's the one being read. */
  hear(at: number, text: string): void {
    if (this.speakingAt() === at) { this.quiet(); return; }
    this.readAloud(at, text, true);
  }

  langName(text: string): string { return LANG_NAME[replyLang(text)]; }

  /** 👎: the answer the box is open under, and the ones already sent. */
  readonly wrongAt = signal<number | null>(null);
  readonly wrongSent = signal<number[]>([]);
  readonly wrongBusy = signal(false);
  wrongMeant = '';

  openWrong(at: number): void { this.wrongMeant = ''; this.wrongAt.set(at); }

  /** Saves what was said, the answer and what was meant, to fix (POST /api/nlp/feedback). */
  sendWrong(at: number): void {
    const list = this.entries();
    const answer = list[at];
    const said = [...list.slice(0, at)].reverse().find((e) => e.role === 'user');
    if (!answer || !said || this.wrongBusy()) return;
    this.wrongBusy.set(true);
    this.http.post('/api/nlp/feedback', { said: said.content, answer: answer.content, by: answer.by, meant: this.wrongMeant.trim() }).subscribe({
      next: () => { this.wrongBusy.set(false); this.wrongAt.set(null); this.wrongSent.update((s) => [...s, at]); },
      error: () => { this.wrongBusy.set(false); },
    });
  }

  private readAloud(at: number, text: string, tapped: boolean): void {
    this.noVoiceAt.set(null);
    // No voice for its language: a tap says so; reading on its own would read it in the wrong language.
    // In the language HomeHub answered in, when the answer says.
    const lang = this.entries()[at]?.lang;
    if (!hasVoiceFor(text, lang)) { if (tapped) this.noVoiceAt.set(at); return; }
    const mine = ++this.reading;
    this.speakingAt.set(at);
    sayAloud(text, () => { if (this.reading === mine) this.speakingAt.set(null); }, lang);
  }

  /** Stop reading aloud. */
  private quiet(): void {
    this.reading++;
    this.speakingAt.set(null);
    this.noVoiceAt.set(null);
    stopSpeaking();
  }

  setMicLang(next: MicLang): void {
    if (!MIC_ORDER.includes(next)) return;
    this.micLang.set(next);
    this.micChosen = next;
    try { localStorage.setItem(MIC_KEY, next); } catch { /* this visit */ }
  }


  /** One tap: listen, show the words as they come, and send them when the speaker stops. */
  toggleMic(): void {
    if (this.listening()) { this.stopMic?.(); return; }
    this.quiet();
    if (this.aloud()) primeSpeech();
    this.touch();
    this.micNote.set('Listening…');
    this.listening.set(true);
    this.stopMic = listenOnce(this.micLang(),
      (text) => this.zone.run(() => { this.draft = text; this.typed.set(text); }),
      (text, error) => this.zone.run(() => {
        this.listening.set(false);
        this.stopMic = null;
        if (error) { this.micNote.set(error === 'not-allowed' || error === 'service-not-allowed' ? 'The microphone isn’t allowed for this page. Allow it in the browser’s settings, or use 🎤 on the keyboard.' : 'Couldn’t hear that. Try again.'); return; }
        this.micNote.set(text ? '' : 'Didn’t hear anything. Tap 🎤 and speak.');
        if (text) { this.draft = text; this.send(); }
      }));
  }

  /** Something happened in the panel: its 2 minutes start again. */
  touch(): void { this.lastActivity = Date.now(); }

  readonly suggestions = [
    'What can HomeHub do?',
    'Which devices are on right now?',
    'How does SOS work?',
    'What can I do with schedules?',
    'When is sunset today?',
    'Turn off all devices'];

  /** What's typed, for the suggestions; the names they're matched against; and recent commands. */
  readonly typed = signal('');
  private readonly names = signal<ChatNames | null>(null);
  private namesAt = 0;
  private readonly recent = signal<string[]>([]);
  /** The latest answer offers its own buttons (Yes and No, or Open Garage Left): nothing else is offered meanwhile. */
  readonly asking = computed(() => {
    const last = this.entries().at(-1);
    return last?.role === 'assistant' && (last.offers?.length ?? 0) > 0;
  });

  readonly chips = computed<Chip[]>(() => {
    const t = this.typed();
    // An empty box in a new chat already shows the starter questions.
    if (!t.trim() && this.entries().length === 0) return [];
    // Waiting for a yes or no: recent commands would only distract, and one tapped would drop the question.
    // Typing still gets its suggestions, since what's typed may be a different command.
    if (!t.trim() && this.asking()) return [];
    return suggest(t, this.names(), t.trim() ? [] : this.recentInLanguage());
  });

  /** Recent commands in the language this conversation is in, when there are any: no Vietnamese in a Cantonese chat. */
  private recentInLanguage(): string[] {
    const last = [...this.entries()].reverse().find((e) => e.role === 'user');
    if (!last) return this.recent();
    const lang = replyLang(last.content);
    const same = this.recent().filter((r) => replyLang(r) === lang);
    return same.length ? same : this.recent();
  }

  /** The names to suggest, fetched again when they may be out of date (device states change). */
  freshNames(): void {
    if (Date.now() - this.namesAt < NAMES_STALE_MS) return;
    this.namesAt = Date.now();
    fetch('/api/nlp/names', { headers: { Authorization: `Bearer ${this.auth.accessToken() ?? ''}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((n: ChatNames | null) => { if (n && Array.isArray(n.devices)) this.zone.run(() => this.names.set(n)); })
      .catch(() => { this.namesAt = 0; });
  }

  useChip(c: Chip): void {
    this.draft = c.text;
    this.typed.set(c.text);
    if (c.send) { this.send(); return; }
    // A name: the box keeps the cursor, at the end, for "for 30 minutes" or Send.
    setTimeout(() => {
      const box = this.chatInput?.nativeElement;
      if (box) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
    });
  }

  private recentKey(): string { return `${RECENT_KEY}.${this.auth.user()?.id ?? ''}`; }

  private loadRecent(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(this.recentKey()) ?? '[]');
      if (Array.isArray(saved)) this.recent.set(saved.filter((x) => typeof x === 'string' && !ANSWER.test(x.trim())).slice(0, MAX_RECENT));
      // Not chosen on this device yet: listen in the language last spoken or typed here (a 粵語 household's wall starts on 粵語).
      const latest = this.recent()[0];
      if (!this.micChosen && latest) this.micLang.set(replyLang(latest));
    } catch { /* none */ }
  }

  /** A command HomeHub's rules carried out: offered again next time the box is empty. */
  private remember(text: string): void {
    const t = text.trim();
    if (!t || t.length > 80 || ANSWER.test(t)) return;
    this.recent.update((list) => [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX_RECENT));
    try { localStorage.setItem(this.recentKey(), JSON.stringify(this.recent())); } catch { /* kept for this visit */ }
  }

  /** The Claude hint: which answer's "See how" is open, and whether this browser said "don't show again". */
  readonly hintOpen = signal<number | null>(null);
  readonly hintOff = signal(((): boolean => { try { return localStorage.getItem(HINT_OFF_KEY) === 'off'; } catch { return false; } })());

  toggleHint(i: number): void { this.hintOpen.update((o) => (o === i ? null : i)); }

  hideHint(): void {
    this.hintOff.set(true);
    try { localStorage.setItem(HINT_OFF_KEY, 'off'); } catch { /* hidden for this visit */ }
  }

  constructor(readonly auth: AuthService, private zone: NgZone, private history: ChatHistory) {
    const id = auth.user()?.id;
    if (id !== undefined) history.open(id);
    this.shouldScroll = true;   // a kept conversation opens at its latest message
    this.loadRecent();
    this.freshNames();
    // The wall panel: left alone for 2 minutes, the conversation goes, so the next person starts fresh.
    this.zone.runOutsideAngular(() => {
      this.idleCheck = setInterval(() => {
        if (!this.panel() || this.loading() || this.listening() || Date.now() - this.lastActivity < PANEL_IDLE_MS) return;
        this.zone.run(() => { this.history.clear(); this.close(); });
      }, 10_000);
    });
  }

  newChat(): void {
    if (this.loading()) return;
    this.quiet();
    this.history.clear();
    this.chatInput?.nativeElement.focus();
  }

  /**
   * The chat fills the window below the menu, so the box to type in is always
   * on screen. The menu's height varies (it wraps to two rows on narrower
   * windows, and notices can appear above the page), and phones have a tab bar
   * at the bottom, so both are measured.
   */
  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      window.addEventListener('resize', this.onResize);
      window.visualViewport?.addEventListener('resize', this.onResize);
      // The tab bar hides while the keyboard is up (core/keyboard.ts, styles.css).
      document.addEventListener('focusin', this.onFocusChange);
      document.addEventListener('focusout', this.onFocusChange);
      this.resizeWatch = new ResizeObserver(this.onResize);
      this.resizeWatch.observe(document.body);
    });
    this.fit();
    // The panel opens ready to type, or to tap the keyboard's 🎤.
    if (this.panel()) setTimeout(() => this.chatInput?.nativeElement.focus(), 50);
  }

  private fit(): void {
    const el = this.chatWrap?.nativeElement;
    if (!el || this.panel()) return;   // the panel's size is its container's
    const top = el.getBoundingClientRect().top + window.scrollY;
    const bottomGap = 24;   // the page's own bottom padding
    // On phones the tab bar is fixed over the bottom of the window: the box to type in goes above it.
    const tabs = document.querySelector('nav.tabs');
    const tabBar = tabs && getComputedStyle(tabs).display !== 'none' ? tabs.getBoundingClientRect().height : 0;
    // A phone's keyboard takes the bottom of the screen. Android Chrome shrinks the window for it
    // (interactive-widget in index.html); Safari only shrinks the visible part, so that's measured too.
    const vv = window.visualViewport;
    const viewH = vv && Math.abs(vv.scale - 1) < 0.01 ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
    // A pinched-in page (core/content-zoom.ts) makes each CSS pixel bigger: the height is given in its own.
    const zoom = (el as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
    const height = Math.max(240, Math.floor((viewH - top - bottomGap - tabBar) / zoom));
    if (el.style.height === `${height}px`) return;
    // Keep the latest message in sight when the keyboard makes the chat shorter.
    const list = this.messageList?.nativeElement;
    const atEnd = !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    el.style.height = `${height}px`;
    if (atEnd) this.scrollToBottom();
  }

  ngAfterViewChecked(): void {
    if (this.shouldScroll) {
      this.scrollToBottom();
      this.shouldScroll = false;
    }
  }

  private scrollToBottom(): void {
    const el = this.messageList?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  useSuggestion(text: string): void {
    this.draft = text;
    this.send();
  }

  send(): void {
    const text = this.draft.trim();
    if (!text || this.loading()) return;
    // A new question: the last answer stops being read.
    this.quiet();
    if (this.aloud()) primeSpeech();

    // The box is disabled while waiting, which takes the cursor out of it. A
    // tapped suggestion doesn't bring it back, so a phone's keyboard stays down.
    const active = document.activeElement;
    this.refocus = !!active && (active === this.chatInput?.nativeElement || active.classList.contains('btn-send'));

    // A reply to "Did you mean…?" (係, phải, yes) isn't a command to offer again.
    const before = this.entries().at(-1);
    const answering = before?.role === 'assistant' && /[?？]\s*$/.test(before.content);

    this.touch();
    this.draft = '';
    this.typed.set('');
    this.history.add({ role: 'user', content: text });
    this._loading.set(true);
    this._streamingText.set('');
    this.shouldScroll = true;

    const history = this.entries()
      .slice(0, -1)
      .filter((e) => !e.error)
      .map((e) => ({ role: e.role, content: e.content }));

    const token   = this.auth.accessToken() ?? '';
    const actions: ActionTaken[] = [];
    const started = Date.now();
    const seconds = () => (Date.now() - started) / 1000;
    let by: ChatEntry['by'];
    let model: string | undefined;
    let help: { links?: HelpLink[]; suggestions?: string[]; hint?: ChatEntry['hint'] } = {};
    let offers: ChatOffer[] = [];
    // The tags' language and device names, from HomeHub (backend nlp/tag-words.ts).
    let tags: { lang?: ChatEntry['lang']; names: Record<string, string> } = { names: {} };
    this.waitingFor.set(null);
    this.waitingModel.set('');
    this.elapsed.set(0);
    clearInterval(this.ticker);
    this.ticker = setInterval(() => this.zone.run(() => this.elapsed.set(Math.floor(seconds()))), 1000);

    fetch('/api/nlp/stream', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body:    JSON.stringify({ message: text, history }),
    }).then(async (res) => {
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();
      let   buf     = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        const lines = buf.split('\n');
        buf = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const event = JSON.parse(line.slice(6));
            this.zone.run(() => {
              if (event.type === 'meta') {
                by = event.by;
                model = event.model;
                this.waitingFor.set(event.by);
                this.waitingModel.set(event.model ?? '');
              } else if (event.type === 'action') {
                actions.push(event.action);
              } else if (event.type === 'offers') {
                offers = Array.isArray(event.offers) ? event.offers.filter((o: ChatOffer) =>
                  (o?.kind === 'open-garage' && Number.isInteger(o.deviceId)) || (o?.kind === 'answer' && typeof o.yes === 'string' && typeof o.no === 'string')
                  || (o?.kind === 'choices' && Array.isArray(o.choices) && o.choices.every((c) => typeof c === 'string'))) : [];
              } else if (event.type === 'tags') {
                tags = { lang: ['en', 'yue', 'zh', 'vi'].includes(event.lang) ? event.lang : undefined, names: event.names && typeof event.names === 'object' ? event.names : {} };
              } else if (event.type === 'help') {
                help = { links: event.links, suggestions: event.suggestions, hint: event.hint };
              } else if (event.type === 'token') {
                this._streamingText.update((t) => t + event.content);
                this.shouldScroll = true;
              } else if (event.type === 'done') {
                const finalText = this._streamingText();
                // Something switched by HomeHub's own rules: a command worth offering again.
                if (by === 'rules' && !answering && actions.some((a) => a.tool !== TABLE_TOOL && a.tool !== LIST_TOOL && (a.result as { success?: boolean } | null)?.success !== false && !(a.result as { error?: unknown } | null)?.error)) this.remember(text);
                // States may have changed: the next suggestions read them again.
                this.namesAt = 0;
                this.history.add({
                  role: 'assistant', content: finalText, by, model, seconds: seconds(),
                  actions: actions.map((a) => {
                    const alias = (a.result as { alias?: unknown } | null)?.alias;
                    const shown = typeof alias === 'string' ? tags.names[alias] : undefined;
                    return typeof shown === 'string' ? { ...a, result: { ...(a.result as object), shown } } : a;
                  }),
                  ...(tags.lang ? { lang: tags.lang } : {}),
                  ...(help.links?.length ? { links: help.links } : {}),
                  ...(help.suggestions?.length ? { next: help.suggestions } : {}),
                  ...(help.hint === 'admin' || help.hint === 'member' ? { hint: help.hint } : {}),
                  ...(offers.length ? { offers } : {}),
                });
                this.finish();
                this.shouldScroll = true;
                if (this.aloud()) this.readAloud(this.entries().length - 1, finalText, false);
              } else if (event.type === 'error') {
                this.history.add({ role: 'assistant', content: event.message, error: true });
                this.finish();
              }
            });
          } catch { /* skip malformed line */ }
        }
      }
    }).catch((err) => {
      this.zone.run(() => {
        this.history.add({ role: 'assistant', content: 'Connection error. Please try again.', error: true });
        this.finish();
      });
    });
  }

  /** The reply is in (or failed): ready for the next message. */
  private finish(): void {
    this.touch();
    this.stopTicker();
    this._loading.set(false);
    this._streamingText.set('');
    if (this.refocus) {
      this.refocus = false;
      // After Angular has re-enabled the box.
      setTimeout(() => this.chatInput?.nativeElement.focus());
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.openCheck);
    this.quiet();
    clearInterval(this.ticker);
    clearInterval(this.idleCheck);
    this.stopMic?.();
    window.removeEventListener('resize', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    document.removeEventListener('focusin', this.onFocusChange);
    document.removeEventListener('focusout', this.onFocusChange);
    this.resizeWatch?.disconnect();
  }

  private stopTicker(): void {
    clearInterval(this.ticker);
    this.waitingFor.set(null);
  }

  answeredBy(entry: ChatEntry): string {
    if (entry.by === 'rules') return 'Answered by HomeHub';
    return `Answered by the AI model${entry.model ? ` (${entry.model})` : ''}`;
  }

  /** 0.2 s, 12 s, 1 min 5 s. */
  duration(seconds: number): string {
    if (seconds < 0.1) return 'under 0.1 s';
    if (seconds < 10) return `${seconds.toFixed(1)} s`;
    const s = Math.round(seconds);
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
  }

  readonly tableOf = tableOf;
  readonly listOf = listOf;

  /** Shopping list items ticked from a list answer here: in the cart, as on the Shopping page. */
  readonly got = signal<ReadonlySet<number>>(new Set());
  tickItem(id: number): void {
    const on = !this.got().has(id);
    const set = (v: boolean) => this.got.update((g) => { const n = new Set(g); if (v) n.add(id); else n.delete(id); return n; });
    set(on);
    this.http.patch(`/api/shopping/items/${id}`, { ticked: on }).subscribe({ error: () => set(!on) });
  }
  readonly taggedActions = taggedActions;

  /** The green tag, in the reply's language. */
  actionLabel(action: ActionTaken, entry: ChatEntry): string {
    return actionLabel(action, entry.lang ?? replyLang(entry.content));
  }
}

/** When to look whether a garage door opened: after the opener has been read again (25 s, MerossDriver), with a margin. */
const DOOR_CHECK_MS = 28_000;
