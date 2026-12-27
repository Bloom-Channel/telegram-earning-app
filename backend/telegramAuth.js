const crypto = require('crypto');

const MAX_AGE_SECONDS = 24 * 60 * 60; // Reject initData older than 24 hours
const MAX_CLOCK_SKEW_SECONDS = 60;

// Verifies Telegram Mini App initData and returns the signed user, or null.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
function verifyInitData(initData, botToken) {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
    params.delete('hash');

    const dataCheckString = [...params.entries()]
        .map(([key, value]) => `${key}=${value}`)
        .sort()
        .join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest();
    if (!crypto.timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return null;

    const age = Math.floor(Date.now() / 1000) - Number(params.get('auth_date'));
    if (!(age >= -MAX_CLOCK_SKEW_SECONDS && age <= MAX_AGE_SECONDS)) return null;

    try {
        const user = JSON.parse(params.get('user'));
        return user && Number.isSafeInteger(user.id) ? user : null;
    } catch {
        return null;
    }
}

// Requires "Authorization: tma <initData>" and that the signed-in user
// is the same user as :telegramId in the URL.
function requireTelegramUser(botToken) {
    return (req, res, next) => {
        const header = req.get('Authorization') || '';
        const user = header.startsWith('tma ') ? verifyInitData(header.slice(4), botToken) : null;

        if (!user) {
            return res.status(401).json({ error: 'Please reopen the app from Telegram' });
        }
        if (String(user.id) !== req.params.telegramId) {
            return res.status(403).json({ error: 'Not allowed' });
        }

        req.telegramUser = user;
        next();
    };
}

module.exports = { verifyInitData, requireTelegramUser };
