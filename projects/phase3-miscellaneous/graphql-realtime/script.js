/*
 * script.js — the browser demo. It runs the SAME engine as the Node CLI and
 * tests (window.GQL from graphql-core.js) entirely in-memory: channels render
 * from a GraphQL query, sending a message runs a `postMessage` mutation, and
 * the live feed is driven by a real `messageAdded` subscription whose async
 * iterator is consumed in the background. No server, no dependencies.
 */
(function () {
  'use strict';
  const GQL = window.GQL;

  // One chat app instance, seeded with a couple of channels.
  const app = GQL.createChatApp();
  app.addChannel('general'); // id 1
  app.addChannel('random');  // id 2

  // --- tiny DOM helpers ---
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  const state = { channelId: '1', subIterator: null, botTimer: null };

  const COLORS = ['#6ea8ff', '#8affc1', '#ff8fd0', '#ffd27a', '#b79bff', '#7ff0e0'];
  const colorFor = (name) => {
    let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return COLORS[h % COLORS.length];
  };

  /* ---------------------------------------------------------------- *
   * Rendering                                                        *
   * ---------------------------------------------------------------- */
  async function renderChannels() {
    const res = await GQL.execute({ schema: app.schema, document: '{ channels { id name } }' });
    const counts = await GQL.execute({ schema: app.schema, document: '{ messages { channel { id } } }' });
    const perChannel = {};
    (counts.data.messages || []).forEach((m) => { const id = m.channel && m.channel.id; if (id) perChannel[id] = (perChannel[id] || 0) + 1; });

    const list = $('#channel-list');
    list.innerHTML = '';
    for (const c of res.data.channels) {
      const li = el('li', c.id === state.channelId ? 'active' : '');
      li.appendChild(el('span', null, '# ' + c.name));
      li.appendChild(el('span', 'count', String(perChannel[c.id] || 0)));
      li.addEventListener('click', () => selectChannel(c.id, c.name));
      list.appendChild(li);
    }
  }

  function addMessageToFeed(m, { animate = true } = {}) {
    const box = $('#messages');
    const placeholder = box.querySelector('.empty');
    if (placeholder) placeholder.remove();

    const row = el('div', 'msg');
    if (!animate) row.style.animation = 'none';
    const av = el('div', 'avatar', (m.author[0] || '?').toUpperCase());
    av.style.background = colorFor(m.author);
    const body = el('div', 'msg-body');
    const meta = el('div', 'msg-meta');
    meta.appendChild(el('span', 'who', m.author));
    meta.appendChild(document.createTextNode('  ·  #' + m.id));
    body.appendChild(meta);
    body.appendChild(el('div', 'msg-text', m.text));
    row.appendChild(av);
    row.appendChild(body);
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  function syntaxHighlight(obj) {
    const json = JSON.stringify(obj, null, 2);
    return json
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"([^"]+)":/g, '<span class="k">"$1"</span>:')
      .replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>')
      .replace(/: (\d+)/g, ': <span class="n">$1</span>');
  }

  function pushToStream(payload) {
    const stream = $('#stream');
    const evt = el('div', 'evt');
    evt.innerHTML = syntaxHighlight(payload);
    stream.insertBefore(evt, stream.firstChild);
    while (stream.children.length > 25) stream.removeChild(stream.lastChild);
  }

  /* ---------------------------------------------------------------- *
   * Subscription: resubscribe whenever the selected channel changes  *
   * ---------------------------------------------------------------- */
  async function startSubscription(channelId) {
    if (state.subIterator) { await state.subIterator.return(); state.subIterator = null; }

    const iter = await GQL.subscribe({
      schema: app.schema,
      document: `subscription { messageAdded(channelId: "${channelId}") { id author text } }`,
    });
    if (iter.errors) { console.error(iter.errors); return; }
    state.subIterator = iter;

    (async () => {
      for await (const ev of iter) {
        if (ev.errors) { console.error(ev.errors); continue; }
        addMessageToFeed(ev.data.messageAdded);
        pushToStream(ev);
        renderChannels(); // keep unread counts fresh
      }
    })();
  }

  async function selectChannel(id, name) {
    state.channelId = id;
    if (!name) {
      const r = await GQL.execute({ schema: app.schema, document: `{ channel(id: "${id}") { name } }` });
      name = r.data.channel ? r.data.channel.name : id;
    }
    $('#feed-title').textContent = '# ' + name;

    // Repaint the feed with existing messages for this channel (no animation).
    const box = $('#messages');
    box.innerHTML = '';
    const res = await GQL.execute({ schema: app.schema, document: `{ messages(channelId: "${id}") { id author text } }` });
    const msgs = res.data.messages || [];
    if (msgs.length === 0) box.appendChild(el('div', 'empty', 'No messages yet — say something, or flip on the bot →'));
    else msgs.forEach((m) => addMessageToFeed(m, { animate: false }));

    await renderChannels();
    await startSubscription(id);
  }

  /* ---------------------------------------------------------------- *
   * Mutations from the UI                                            *
   * ---------------------------------------------------------------- */
  async function postMessage(author, text) {
    const res = await GQL.execute({
      schema: app.schema,
      document: 'mutation P($c: ID!, $a: String!, $t: String!) { postMessage(channelId: $c, author: $a, text: $t) { id } }',
      variableValues: { c: state.channelId, a: author, t: text },
    });
    if (res.errors) console.error(res.errors);
  }

  /* ---------------------------------------------------------------- *
   * Wiring up the controls                                           *
   * ---------------------------------------------------------------- */
  $('#compose').addEventListener('submit', (e) => {
    e.preventDefault();
    const author = ($('#author').value || 'anon').trim();
    const text = $('#text').value.trim();
    if (!text) return;
    $('#text').value = '';
    postMessage(author, text);
  });

  $('#new-channel').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#channel-name').value.trim();
    if (!name) return;
    $('#channel-name').value = '';
    const res = await GQL.execute({
      schema: app.schema,
      document: 'mutation C($n: String!) { createChannel(name: $n) { id name } }',
      variableValues: { n: name },
    });
    if (res.errors) { alert(res.errors[0].message); return; }
    await selectChannel(res.data.createChannel.id, res.data.createChannel.name);
  });

  // Tabs.
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const which = tab.dataset.tab;
      $('#tab-stream').classList.toggle('hidden', which !== 'stream');
      $('#tab-console').classList.toggle('hidden', which !== 'console');
    });
  });

  // Query console.
  $('#run-query').addEventListener('click', async () => {
    const q = $('#query-input').value;
    let result;
    try {
      const op = GQL.parse(q).definitions.find((d) => d.kind === 'Operation');
      result = op && op.operation === 'subscription'
        ? { note: 'subscriptions stream in the feed — try a query or mutation here' }
        : await GQL.execute({ schema: app.schema, document: q });
    } catch (e) { result = { errors: [{ message: e.message }] }; }
    $('#query-output').innerHTML = syntaxHighlight(result);
    renderChannels();
    // If a mutation changed the current channel, repaint.
    if (/postMessage|createChannel/.test(q)) selectChannel(state.channelId);
  });

  // Auto-chatter bot: posts a random line to the current channel on a timer.
  const BOT_LINES = [
    'anyone around?', 'shipping the realtime feature now', 'subscriptions just worked 🎉',
    'no AWS, all vanilla JS', 'the websocket frames round-trip perfectly', 'pushed a new build',
    'who wrote this parser? 👀', 'love a good pubsub', 'that diff is tight', 'LGTM',
  ];
  const BOT_NAMES = ['nova', 'echo', 'pixel', 'quark'];
  $('#bot-toggle').addEventListener('change', (e) => {
    if (e.target.checked) {
      state.botTimer = setInterval(() => {
        const who = BOT_NAMES[(Math.random() * BOT_NAMES.length) | 0];
        const line = BOT_LINES[(Math.random() * BOT_LINES.length) | 0];
        postMessage(who, line);
      }, 1600);
    } else {
      clearInterval(state.botTimer); state.botTimer = null;
    }
  });

  // Seed a couple of messages so the feed isn't empty, then boot.
  app.postMessage('1', 'ada', 'welcome to the realtime GraphQL demo!');
  app.postMessage('1', 'bob', 'try sending a message, or open the query console →');
  selectChannel('1', 'general');
})();
