require('dotenv').config();

const axios = require('axios');
const https = require('https');
const moment = require('moment-timezone');
const fs = require('fs');
const dns = require('dns');
const express = require('express');
const FormData = require('form-data');

const app = express();

//
// ======================================================
// ENV VALIDATION
// ======================================================
//

const REQUIRED_ENV = [
  'BOT_TOKEN',
  'CHANNEL_ID',
  'RELAY_CHANNEL_ID',
  'WEBHOOK_URL',
  'WEBHOOK_SECRET',
  'MY_TELEGRAM_ID'
];

for (const key of REQUIRED_ENV) {

  if (!process.env[key]) {

    console.error(`ENV MISSING: ${key}`);
    process.exit(1);
  }
}

//
// ======================================================
// TOKEN CLEANER
// ======================================================
//

let rawToken =
  process.env.BOT_TOKEN || '';

rawToken = rawToken.replace(
  /[\s\u0000-\u001F\u007F-\u009F\u2000-\u200F\u2028-\u202F\u205F-\u206F\uFEFF\u180E]+/g,
  ''
);

const parts =
  rawToken.split(':');

if (parts.length === 2) {

  rawToken =
    parts[0].trim() +
    ':' +
    parts[1].trim();
}

const BOT_TOKEN =
  rawToken.replace(
    /[^0-9A-Za-z:\-_]/g,
    ''
  );

if (!/^\d+:[\w-]+$/.test(BOT_TOKEN)) {

  console.error('BOT TOKEN INVALID');
  process.exit(1);
}

//
// ======================================================
// CONST
// ======================================================
//

const TELEGRAM_API =
  `https://api.telegram.org/bot${BOT_TOKEN}`;

const CHANNEL_ID =
  process.env.CHANNEL_ID;

const RELAY_CHANNEL_ID =
  process.env.RELAY_CHANNEL_ID;

const PORT = 5555;

const LOG_FILE =
  './output.log';

const CATEGORY_FILE =
  './kategory.json';

//
// ======================================================
// CREATE FOLDER
// ======================================================
//

[
  './data',
  './backup',
  './img'
].forEach(dir => {

  if (!fs.existsSync(dir)) {

    fs.mkdirSync(dir);
  }
});

//
// ======================================================
// AXIOS
// ======================================================
//

const axiosInstance = axios.create({

  timeout: 20000,
  proxy: false,

  maxBodyLength: Infinity,
  maxContentLength: Infinity,

  httpsAgent: new https.Agent({

    keepAlive: false,
    rejectUnauthorized: true,
    timeout: 20000,
    family: 4

  }),

  lookup: (
    hostname,
    options,
    callback
  ) => {

    dns.lookup(
      hostname,
      { family: 4 },
      callback
    );
  }
});

//
// ======================================================
// DAILY FILE
// ======================================================
//

function getTodayFile() {

  const date =
    moment()
      .tz('Asia/Jakarta')
      .format('YYYY-MM-DD');

  return `./data/rekap_${date}.json`;
}

//
// ======================================================
// LOAD CATEGORY
// ======================================================
//

function loadCategories() {

  try {

    const raw =
      fs.readFileSync(
        CATEGORY_FILE,
        'utf8'
      );

    return JSON.parse(raw)
      .categories;

  } catch (e) {

    console.error(
      'FAILED LOAD CATEGORY:',
      e.message
    );

    process.exit(1);
  }
}

//
// ======================================================
// DEFAULT DATA
// ======================================================
//

function defaultData() {

  const categories =
    loadCategories();

  const obj = {};

  for (const key in categories) {

    obj[key] = [];
  }

  return obj;
}

//
// ======================================================
// OWNER LOG
// ======================================================
//

async function sendOwnerLog(message) {

  try {

    await axiosInstance.post(
      TELEGRAM_API + '/sendMessage',
      {
        chat_id:
          process.env.MY_TELEGRAM_ID,

        text: message,

        parse_mode: 'HTML'
      }
    );

  } catch (e) {

    console.error(
      'FAILED SEND OWNER LOG:',
      e.message
    );
  }
}

//
// ======================================================
// LOG SYSTEM
// ======================================================
//

async function logMessage(
  message,
  type = 'INFO'
) {

  const ts =
    moment()
      .tz('Asia/Jakarta')
      .format(
        'YYYY-MM-DD HH:mm:ss'
      );

  const line =
    `[${ts}] [${type}] ${message}`;

  console.log(line);

  fs.appendFileSync(
    LOG_FILE,
    line + '\n'
  );

  let emoji = '&#128204;';

  if (type === 'START')
    emoji = '&#128640;';

  if (type === 'ERROR')
    emoji = '&#10060;';

  if (type === 'RECAP')
    emoji = '&#9989;';

  if (type === 'WARNING')
    emoji = '&#9888;&#65039;';

  if (type === 'SHUTDOWN')
    emoji = '&#128721;';

  if (type === 'INFO')
    emoji = '&#8505;&#65039;';

  await sendOwnerLog(
    `${emoji} ${line}`
  );
}

//
// ======================================================
// TELEGRAM REQUEST
// ======================================================
//

async function telegramRequest(
  method,
  payload,
  retry = 3
) {

  for (
    let i = 1;
    i <= retry;
    i++
  ) {

    try {

      return await axiosInstance.post(
        `${TELEGRAM_API}/${method}`,
        payload
      );

    } catch (e) {

      await logMessage(
        `${method} retry ${i}/${retry}`,
        'WARNING'
      );

      if (i === retry) {

        throw e;
      }

      await new Promise(r =>
        setTimeout(
          r,
          3000 * i
        )
      );
    }
  }
}

//
// ======================================================
// ATOMIC WRITE JSON
// ======================================================
//

function atomicWriteJSON(
  file,
  data
) {

  const temp =
    file + '.tmp';

  fs.writeFileSync(
    temp,
    JSON.stringify(
      data,
      null,
      2
    )
  );

  fs.renameSync(
    temp,
    file
  );
}

//
// ======================================================
// INIT JSON
// ======================================================
//

function initializeJsonFile() {

  const file =
    getTodayFile();

  if (
    !fs.existsSync(file)
  ) {

    atomicWriteJSON(
      file,
      defaultData()
    );
  }
}

//
// ======================================================
// LOAD DATA
// ======================================================
//

function loadData() {

  const file =
    getTodayFile();

  initializeJsonFile();

  try {

    return JSON.parse(
      fs.readFileSync(
        file,
        'utf8'
      )
    );

  } catch (e) {

    const backup =
      './backup/corrupt_' +
      Date.now() +
      '.json';

    fs.copyFileSync(
      file,
      backup
    );

    atomicWriteJSON(
      file,
      defaultData()
    );

    return defaultData();
  }
}

//
// ======================================================
// SAVE DATA
// ======================================================
//

function saveData(data) {

  atomicWriteJSON(
    getTodayFile(),
    data
  );
}

//
// ======================================================
// BACKUP
// ======================================================
//

function backupCurrentFile() {

  const file =
    getTodayFile();

  if (
    !fs.existsSync(file)
  ) return;

  const ts =
    moment()
      .tz('Asia/Jakarta')
      .format(
        'YYYYMMDD_HHmmss'
      );

  fs.copyFileSync(
    file,
    `./backup/backup_${ts}.json`
  );
}

//
// ======================================================
// SANITIZE HTML
// ======================================================
//

function sanitizeHtml(text) {

  if (!text)
    return '';

  return text
    .replace(
      /&/g,
      '&amp;'
    )
    .replace(
      /</g,
      '&lt;'
    )
    .replace(
      />/g,
      '&gt;'
    );
}

//
// ======================================================
// SPLIT MESSAGE
// ======================================================
//

function splitMessage(
  text,
  max = 4000
) {

  const chunks = [];

  while (
    text.length > max
  ) {

    let slice =
      text.slice(0, max);

    let last =
      slice.lastIndexOf('\n');

    if (last === -1)
      last = max;

    chunks.push(
      text.slice(0, last)
    );

    text =
      text.slice(last);
  }

  chunks.push(text);

  return chunks;
}

//
// ======================================================
// PROCESS MESSAGE
// ======================================================
//

async function processMessage(
  msg
) {

  try {

    const text =
      msg.text ||
      msg.caption ||
      '';

    const lower =
      text.toLowerCase();

    const messageId =
      msg.message_id;

    const title =
      text
        .split('\n')[0]
        .slice(0, 120);

    const link =
      `https://t.me/c/${
        CHANNEL_ID.replace(
          '-100',
          ''
        )
      }/${messageId}`;

    const categories =
      loadCategories();

    const data =
      loadData();

    let matched = false;

    //
    // PRIORITY SYSTEM
    //

    const priority = [

      'Landing',
      'Node',
      'Testnet',
      'Whitelist & Early Access',
      'Airdrop',
      'Depin',
      'Retroactive',
      'Quest',
      'Info Update',
      'Reminder'

    ];

    for (
      const categoryName
      of priority
    ) {

      if (
        !categories[
          categoryName
        ]
      ) {
        continue;
      }

      const config =
        categories[
          categoryName
        ];

      const hashtags =
        config.hashtags || [];

      let found = false;

      for (
        const tag
        of hashtags
      ) {

        if (
          lower.includes(
            tag.toLowerCase()
          )
        ) {

          found = true;
          break;
        }
      }

      //
      // MATCH FOUND
      //

      if (found) {

        const cat =
          categoryName;

        const exists =
          data[cat].some(
            x =>
              x.message_id ===
              messageId
          );

        if (!exists) {

          data[cat].push({

            message_id:
              messageId,

            title,

            link

          });

          matched = true;

          await logMessage(
            `Saved ${messageId} -> ${cat}`,
            'INFO'
          );
        }

        //
        // STOP TOTAL
        //

        break;
      }
    }

    if (matched) {

      saveData(data);
    }

  } catch (e) {

    await logMessage(
      e.stack,
      'ERROR'
    );
  }
}

//
// ======================================================
// VALIDATE POSTS
// ======================================================
//

async function validatePosts() {

  const data =
    loadData();

  for (const cat in data) {

    const valid = [];

    for (
      const post
      of data[cat]
    ) {

      try {

        await telegramRequest(
          'copyMessage',
          {
            chat_id:
              process.env.MY_TELEGRAM_ID,

            from_chat_id:
              CHANNEL_ID,

            message_id:
              post.message_id
          },
          1
        );

        valid.push(post);

      } catch (e) {

        await logMessage(
          `Deleted removed ${post.message_id}`,
          'WARNING'
        );
      }
    }

    data[cat] = valid;
  }

  saveData(data);
}

//
// ======================================================
// SEND RECAP
// ======================================================
//

async function sendRecap() {

  await validatePosts();

  const data =
    loadData();

  const categories =
    loadCategories();

  let text =
`&#128276; <b>List Airdrop Tanggal ${
moment()
.tz('Asia/Jakarta')
.format('DD MMM YYYY')
}</b>\n`;

  for (
    const cat
    in categories
  ) {

    const cfg =
      categories[cat];

    if (
      !data[cat] ||
      !data[cat].length
    ) continue;

    text +=
`\n${cfg.emoji} <b>${cat}</b>\n\n`;

    for (
      const post
      of data[cat]
    ) {

      text +=
`&#8594; <a href="${post.link}">${sanitizeHtml(post.title)}</a>\n`;
    }
  }

  //
  // SEND IMAGE
  //

  if (
    fs.existsSync(
      './img/balstot.png'
    )
  ) {

    try {

      const form =
        new FormData();

      form.append(
        'chat_id',
        RELAY_CHANNEL_ID
      );

      form.append(
        'photo',
        fs.createReadStream(
          './img/balstot.png'
        )
      );

      await axiosInstance.post(
        TELEGRAM_API +
          '/sendPhoto',
        form,
        {
          headers:
            form.getHeaders()
        }
      );

    } catch (e) {

      await logMessage(
        e.message,
        'WARNING'
      );
    }
  }

  //
  // SPLIT MESSAGE
  //

  const parts =
    splitMessage(text);

  for (
    const part
    of parts
  ) {

    await telegramRequest(
      'sendMessage',
      {
        chat_id:
          RELAY_CHANNEL_ID,

        text: part,

        parse_mode:
          'HTML',

        disable_web_page_preview:
          true
      }
    );

    await new Promise(r =>
      setTimeout(
        r,
        1500
      )
    );
  }

  backupCurrentFile();

  atomicWriteJSON(
    getTodayFile(),
    defaultData()
  );

  await logMessage(
    'Recap sent successfully',
    'RECAP'
  );
}

//
// ======================================================
// TEST RECAP
// ======================================================
//

app.get(
  '/test-recap',
  async (req, res) => {

    //
    // SECRET KEY VALIDATION
    //

    if (
      req.query.key !==
      process.env.WEBHOOK_SECRET
    ) {

      return res.sendStatus(403);
    }

    try {

      await logMessage(
        'Manual test recap triggered',
        'INFO'
      );

      await sendRecap();

      res.send(
        'TEST RECAP SUCCESS'
      );

    } catch (e) {

      await logMessage(
        e.stack,
        'ERROR'
      );

      res.status(500).send(
        e.message
      );
    }
  }
);

//
// ======================================================
// HEALTH
// ======================================================
//

app.get(
  '/health',
  (req, res) => {

    res.json({

      status: 'OK',

      uptime:
        process.uptime(),

      memory:
        process.memoryUsage(),

      time:
        new Date()
          .toISOString()

    });
  }
);

//
// ======================================================
// WEBHOOK
// ======================================================
//

app.use(
  express.json({
    limit: '20mb'
  })
);

app.post(
  '/webhook',
  async (
    req,
    res
  ) => {

    try {

      const secret =
        req.headers[
          'x-telegram-bot-api-secret-token'
        ];

      if (
        secret !==
        process.env.WEBHOOK_SECRET
      ) {

        return res.sendStatus(
          403
        );
      }

      const update =
        req.body;

      if (
        update.channel_post &&
        update.channel_post.chat.id.toString() === CHANNEL_ID
      ) {

        await processMessage(
          update.channel_post
        );
      }

      res.sendStatus(200);

    } catch (e) {

      await logMessage(
        e.stack,
        'ERROR'
      );

      res.sendStatus(500);
    }
  }
);

//
// ======================================================
// WEBHOOK SETUP
// ======================================================
//

async function setupWebhook() {

  const url =
    process.env.WEBHOOK_URL +
    '/webhook';

  await telegramRequest(
    'setWebhook',
    {

      url,

      secret_token:
        process.env.WEBHOOK_SECRET,

      allowed_updates: [
        'channel_post'
      ]
    }
  );

  await logMessage(
    'Webhook connected',
    'START'
  );
}

//
// ======================================================
// HEARTBEAT
// ======================================================
//

async function heartbeat() {

  const ram =
    Math.round(
      process.memoryUsage()
        .rss /
        1024 /
        1024
    );

  const uptime =
    Math.floor(
      process.uptime() /
      3600
    );

  await sendOwnerLog(
`&#128147; <b>BOT STILL RUNNING</b>

&#9201; Uptime: ${uptime}h
&#129504; RAM: ${ram}MB
&#127760; Webhook: OK
&#128337; ${moment().tz('Asia/Jakarta').format('DD MMM YYYY HH:mm:ss')}`
  );
}

//
// ======================================================
// CRASH REPORTER
// ======================================================
//

process.on(
  'unhandledRejection',
  async err => {

    await logMessage(
      err.stack,
      'ERROR'
    );
  }
);

process.on(
  'uncaughtException',
  async err => {

    await logMessage(
      err.stack,
      'ERROR'
    );
  }
);

//
// ======================================================
// GRACEFUL SHUTDOWN
// ======================================================
//

async function gracefulShutdown(
  signal
) {

  await logMessage(
    `Graceful shutdown ${signal}`,
    'SHUTDOWN'
  );

  try {

    backupCurrentFile();

  } catch (e) {}

  process.exit(0);
}

process.on(
  'SIGINT',
  () =>
    gracefulShutdown(
      'SIGINT'
    )
);

process.on(
  'SIGTERM',
  () =>
    gracefulShutdown(
      'SIGTERM'
    )
);

//
// ======================================================
// MAIN
// ======================================================
//

async function main() {

  initializeJsonFile();

  await logMessage(
    '=== BOT STARTING ===',
    'START'
  );

  await setupWebhook();

  await sendOwnerLog(
`&#128640; <b>BOT ONLINE</b>

&#127760; Webhook Connected
&#128225; Relay: ${RELAY_CHANNEL_ID}
&#128337; ${moment().tz('Asia/Jakarta').format('DD MMM YYYY HH:mm:ss')}`
  );

  //
  // RECAP TIMER
  //

  setInterval(
    async () => {

      try {

        const now =
          moment().tz(
            'Asia/Jakarta'
          );

        const h =
          now.hour();

        const m =
          now.minute();

        //
        // RECAP
        //

        if (
          h === 23 &&
          m === 50
        ) {

          await sendRecap();
        }

      } catch (e) {

        await logMessage(
          e.stack,
          'ERROR'
        );
      }

    },
    60000
  );

  //
  // HEARTBEAT
  //

  setInterval(
    heartbeat,
    21600000
  );

  //
  // SERVER
  //

  app.listen(
    PORT,
    async () => {

      await logMessage(
        `Server listening on port ${PORT}`,
        'START'
      );
    }
  );
}

main();