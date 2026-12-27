const express = require('express');
const cors = require('cors');
const db = require('./database');
const { requireTelegramUser } = require('./telegramAuth');
require('dotenv').config();

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
    console.error('❌ BOT_TOKEN is missing! The API needs it to verify Telegram users.');
    process.exit(1);
}

const app = express();
app.use(cors());
app.use(express.json());

const FARM_AMOUNT = 100;
const COOLDOWN_SECONDS = 300; // 5 minutes
const MIN_WITHDRAWAL = 5000;
const WITHDRAWAL_FEE_PERCENT = 10; // 10% platform fee
const REFERRAL_BONUS = 500; // Coins earned by referrer when friend joins

// Rewards are decided here, never by the client.
// Keep the IDs and amounts in sync with TASKS in frontend/app.js.
const TASK_REWARDS = new Map([
    ['join_channel', 500],
    ['join_group', 300]
]);

const requireUser = requireTelegramUser(BOT_TOKEN);

// Get user data (with automatic referral bonus)
app.get('/api/user/:telegramId', requireUser, (req, res) => {
    const { telegramId } = req.params;
    const user = db.getUser(telegramId);

    if (user) {
        return res.json({
            balance: user.balance,
            total_earned: user.total_earned,
            last_farm_time: user.last_farm_time,
            referrer_id: user.referrer_id
        });
    }

    // NEW USER - only accept a referrer that exists and isn't the user
    const ref = req.query.ref;
    const validRef = typeof ref === 'string' && /^\d+$/.test(ref) && ref !== telegramId;
    const referrer = validRef ? db.getUser(ref) : null;

    db.createUser(telegramId, req.telegramUser.username, referrer ? ref : null);

    if (referrer) {
        db.updateUser(ref, {
            balance: referrer.balance + REFERRAL_BONUS,
            total_earned: referrer.total_earned + REFERRAL_BONUS
        });
    }

    res.json({ balance: 0, total_earned: 0, last_farm_time: 0 });
});

// Farm action - earn coins
app.post('/api/farm/:telegramId', requireUser, (req, res) => {
    const { telegramId } = req.params;
    const user = db.getUser(telegramId);

    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }

    const now = Math.floor(Date.now() / 1000);
    const waitTime = user.last_farm_time + COOLDOWN_SECONDS - now;

    if (waitTime > 0) {
        return res.status(400).json({
            error: `Wait ${Math.ceil(waitTime / 60)} minutes`,
            nextAvailable: user.last_farm_time + COOLDOWN_SECONDS
        });
    }

    const newBalance = user.balance + FARM_AMOUNT;
    db.updateUser(telegramId, {
        balance: newBalance,
        total_earned: user.total_earned + FARM_AMOUNT,
        last_farm_time: now
    });

    res.json({
        success: true,
        earned: FARM_AMOUNT,
        newBalance,
        nextAvailable: now + COOLDOWN_SECONDS
    });
});

// Complete a task
app.post('/api/complete-task/:telegramId', requireUser, (req, res) => {
    const { telegramId } = req.params;
    const { taskId } = req.body;
    const reward = TASK_REWARDS.get(taskId);

    if (reward === undefined) {
        return res.status(400).json({ error: 'Unknown task' });
    }

    const user = db.getUser(telegramId);
    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }

    if (db.isTaskCompleted(telegramId, taskId)) {
        return res.status(400).json({ error: 'Task already completed' });
    }

    const newBalance = user.balance + reward;
    db.completeTask(telegramId, taskId, Math.floor(Date.now() / 1000));
    db.updateUser(telegramId, {
        balance: newBalance,
        total_earned: user.total_earned + reward
    });

    res.json({ success: true, reward, newBalance });
});

// Request withdrawal with fee
app.post('/api/withdraw/:telegramId', requireUser, (req, res) => {
    const { telegramId } = req.params;
    const { amount } = req.body;

    if (!Number.isSafeInteger(amount)) {
        return res.status(400).json({ error: 'Invalid amount' });
    }
    if (amount < MIN_WITHDRAWAL) {
        return res.status(400).json({ error: `Minimum withdrawal is ${MIN_WITHDRAWAL} coins` });
    }

    const user = db.getUser(telegramId);
    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }
    if (user.balance < amount) {
        return res.status(400).json({ error: 'Insufficient balance' });
    }

    const fee = Math.floor(amount * WITHDRAWAL_FEE_PERCENT / 100);
    const userAmount = amount - fee;

    db.updateUser(telegramId, { balance: user.balance - amount });
    db.addWithdrawal(telegramId, userAmount, fee);

    res.json({
        success: true,
        message: `Withdrawal request submitted! Fee: ${fee} coins (${WITHDRAWAL_FEE_PERCENT}%)`,
        requestedAmount: userAmount,
        fee
    });
});

// Get referral stats
app.get('/api/referrals/:telegramId', requireUser, (req, res) => {
    const referrals = db.getReferrals(req.params.telegramId);
    res.json({ count: referrals.length, referrals });
});

// Check if task is completed
app.get('/api/check-task/:telegramId/:taskId', requireUser, (req, res) => {
    const { telegramId, taskId } = req.params;
    res.json({ completed: db.isTaskCompleted(telegramId, taskId) });
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`💰 Withdrawal fee: ${WITHDRAWAL_FEE_PERCENT}%`);
    console.log(`🎁 Referral bonus: ${REFERRAL_BONUS} coins`);
});
