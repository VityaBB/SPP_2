'use strict';

const nodemailer = require('nodemailer');

const config = require('../config');
const { logger } = require('./../logger');
const { HttpError } = require('../errors');

let transporter = null;
let mirrorTransporter = null;
let mirrorProblem = '';
const outbox = [];

function createSmtpTransport(options) {
  return nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: options.secure,
    auth: options.user ? { user: options.user, pass: options.pass } : undefined,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 10000
  });
}

function createTransport() {
  if (config.smtp.host) return createSmtpTransport(config.smtp);

  // Без SMTP письма не теряются: они попадают в структурированный лог.
  return nodemailer.createTransport({ jsonTransport: true });
}

function getTransporter() {
  if (!transporter) transporter = createTransport();
  return transporter;
}

/**
 * Второй транспорт для копии письма. Возвращает null, если копирование
 * выключено, не настроено или указывает на тот же сервер, что и основной.
 */
function getMirrorTransporter() {
  const mirror = config.smtp.mirror;
  if (!mirror.enabled) return null;

  if (!mirror.host) {
    if (mirrorProblem !== 'no-host') {
      mirrorProblem = 'no-host';
      logger.warn('mail.mirror_disabled', {
        reason: 'MAIL_MIRROR_HOST не задан'
      });
    }
    return null;
  }

  if (mirror.host === config.smtp.host && mirror.port === config.smtp.port) {
    if (mirrorProblem !== 'same-host') {
      mirrorProblem = 'same-host';
      logger.warn('mail.mirror_skipped', {
        reason: 'Копия совпадает с основным SMTP-сервером',
        host: mirror.host,
        port: mirror.port
      });
    }
    return null;
  }

  if (!mirrorTransporter) mirrorTransporter = createSmtpTransport(mirror);
  return mirrorTransporter;
}

/**
 * Копия письма во второй SMTP. Ошибка копирования не должна ломать
 * основную доставку: она только логируется.
 */
async function mirrorMail(message) {
  const mirror = getMirrorTransporter();
  if (!mirror) return null;

  try {
    const info = await mirror.sendMail({
      ...message,
      subject: `[копия] ${message.subject}`
    });
    logger.info('mail.mirrored', {
      to: message.to,
      subject: message.subject,
      host: config.smtp.mirror.host,
      port: config.smtp.mirror.port,
      messageId: info.messageId
    });
    return info;
  } catch (error) {
    logger.error('mail.mirror_failed', {
      to: message.to,
      host: config.smtp.mirror.host,
      port: config.smtp.mirror.port,
      error
    });
    return null;
  }
}

function resetTransport() {
  transporter = null;
  mirrorTransporter = null;
  mirrorProblem = '';
}

async function sendMail({ to, subject, text }) {
  const message = {
    from: config.smtp.from,
    to,
    subject,
    text
  };

  const info = await getTransporter().sendMail(message);

  outbox.push({
    to,
    subject,
    text,
    messageId: info.messageId,
    at: new Date().toISOString()
  });

  if (config.smtp.host) {
    logger.info('mail.sent', { to, subject, messageId: info.messageId });
  } else {
    logger.info('mail.dev_outbox', { to, subject, text });
  }

  await mirrorMail(message);

  return info;
}

function resetPasswordEmail({ email, name, token }) {
  const link = `${config.appOrigin}/#/reset-password?token=${encodeURIComponent(token)}`;

  return {
    to: email,
    subject: 'Восстановление доступа к «Списку задач»',
    text: [
      `Здравствуйте, ${name}!`,
      '',
      'Для восстановления доступа к приложению перейдите по ссылке:',
      link,
      '',
      `Ссылка действует ${Math.round(config.auth.resetTtlMs / 60000)} мин и может быть использована один раз.`,
      'Если вы не запрашивали восстановление, просто проигнорируйте письмо.'
    ].join('\n')
  };
}

async function sendPasswordResetEmail(options) {
  try {
    await sendMail(resetPasswordEmail(options));
  } catch (error) {
    logger.error('mail.send_failed', { to: options.email, error });
    throw new HttpError(502, 'Не удалось отправить письмо', {
      detail: 'Почтовый сервис временно недоступен, попробуйте позже',
      expose: true
    });
  }
}

function getOutbox() {
  return outbox.slice();
}

function clearOutbox() {
  outbox.length = 0;
}

module.exports = {
  sendMail,
  sendPasswordResetEmail,
  getOutbox,
  clearOutbox,
  resetTransport
};
