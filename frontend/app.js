// PRODUCTION CONFIGURATION - CoinFarm
const API_URL = 'https://telegram-earning-app.onrender.com/api';

// Your actual Telegram bot username (without @)
const BOT_USERNAME = 'TGDock2026_bot';

// Your community links
const COMMUNITY_LINKS = {
    group: 'https://t.me/Coinfarm_chat',
    channel: 'https://t.me/coinfarm_updates'
};

let tg = window.Telegram.WebApp;
tg.expand(); // Expand to full screen

// Calls the API with Telegram's signed initData so the server can verify the user
function apiFetch(path, options = {}) {
    return fetch(`${API_URL}${path}`, {
        ...options,
        headers: { ...options.headers, Authorization: `tma ${tg.initData}` }
    });
}

let userData = null;

// Tasks configuration (NO invite task - referrals are automatic)
const TASKS = [
    { id: 'join_channel', name: 'Join Our Channel', reward: 500, url: COMMUNITY_LINKS.channel },
    { id: 'join_group', name: 'Join Community Group', reward: 300, url: COMMUNITY_LINKS.group }
];

// Coin packs for purchase
const COIN_PACKS = {
    small: { stars: 5, coins: 500, name: 'Small Pack' },
    medium: { stars: 20, coins: 2500, name: 'Medium Pack' },
    large: { stars: 50, coins: 7500, name: 'Large Pack' }
};

// Initialize
async function init() {
    const telegramId = tg.initDataUnsafe?.user?.id;
    
    if (!telegramId) {
        showToast('Please open this app from Telegram');
        return;
    }
    
    // Check for referral in URL params
    const urlParams = new URLSearchParams(window.location.search);
    const referrerId = urlParams.get('ref');
    
    // Load user data
    await loadUserData(telegramId, referrerId);
    loadTasks();
    loadReferralStats();
    updateReferralLinkDisplay(telegramId);
    setupPurchaseButtons();
    
    // Setup event listeners
    document.getElementById('farmButton').addEventListener('click', () => farm(telegramId));
    document.getElementById('copyLinkBtn').addEventListener('click', () => copyReferralLink(telegramId));
    document.getElementById('withdrawBtn').addEventListener('click', () => withdraw(telegramId));
}

async function loadUserData(telegramId, referrerId) {
    try {
        let path = `/user/${telegramId}`;
        if (referrerId) path += `?ref=${encodeURIComponent(referrerId)}`;
        
        const response = await apiFetch(path);
        const data = await response.json();
        if (!response.ok) {
            showToast(data.error || 'Failed to load data');
            return;
        }
        userData = data;
        
        document.getElementById('balance').textContent = userData.balance || 0;
        document.getElementById('totalEarned').textContent = userData.total_earned || 0;
    } catch (error) {
        console.error('Error loading user:', error);
        showToast('Failed to load data');
    }
}

async function farm(telegramId) {
    const farmBtn = document.getElementById('farmButton');
    farmBtn.style.pointerEvents = 'none';
    
    try {
        const response = await apiFetch(`/farm/${telegramId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (!response.ok) {
            const error = await response.json();
            showToast(error.error);
            if (error.nextAvailable) {
                startCooldown(error.nextAvailable);
            }
            return;
        }
        
        const result = await response.json();
        document.getElementById('balance').textContent = result.newBalance;
        showToast(`+${result.earned} coins!`);
        
        const farmCircle = document.querySelector('.farm-circle');
        farmCircle.style.transform = 'scale(0.95)';
        setTimeout(() => {
            farmCircle.style.transform = '';
        }, 200);
        
        if (result.nextAvailable) {
            startCooldown(result.nextAvailable);
        }
    } catch (error) {
        console.error('Farm error:', error);
        showToast('Network error');
    } finally {
        farmBtn.style.pointerEvents = 'auto';
    }
}

function startCooldown(nextAvailableTimestamp) {
    const timerElement = document.getElementById('cooldownTimer');
    
    function updateTimer() {
        const now = Math.floor(Date.now() / 1000);
        const remaining = nextAvailableTimestamp - now;
        
        if (remaining <= 0) {
            timerElement.textContent = '✨ Ready to farm! ✨';
            clearInterval(timerInterval);
            return;
        }
        
        const hours = Math.floor(remaining / 3600);
        const minutes = Math.floor((remaining % 3600) / 60);
        const seconds = remaining % 60;
        
        timerElement.textContent = `Next farm in: ${hours}h ${minutes}m ${seconds}s`;
    }
    
    updateTimer();
    const timerInterval = setInterval(updateTimer, 1000);
}

function loadTasks() {
    const tasksList = document.getElementById('tasksList');
    if (!tasksList) return;
    
    tasksList.innerHTML = '';
    
    TASKS.forEach(task => {
        const taskElement = document.createElement('div');
        taskElement.className = 'task-item';
        taskElement.innerHTML = `
            <div class="task-info">
                <h4>${task.name}</h4>
                <p>Reward: ${task.reward} coins</p>
            </div>
            <button class="task-button" data-task-id="${task.id}" data-url="${task.url || ''}">
                Complete
            </button>
        `;
        
        tasksList.appendChild(taskElement);
    });
    
    document.querySelectorAll('.task-button').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const telegramId = tg.initDataUnsafe?.user?.id;
            const taskId = btn.dataset.taskId;
            const url = btn.dataset.url;
            
            if (url) {
                window.open(url, '_blank');
            }
            
            await completeTask(telegramId, taskId);
            btn.textContent = '✓ Completed';
            btn.classList.add('completed');
            btn.disabled = true;
        });
    });
}

async function completeTask(telegramId, taskId) {
    try {
        const response = await apiFetch(`/complete-task/${telegramId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId })
        });
        
        if (response.ok) {
            const result = await response.json();
            document.getElementById('balance').textContent = result.newBalance;
            showToast(`+${result.reward} coins earned!`);
        } else {
            const error = await response.json();
            showToast(error.error || 'Task already completed');
        }
    } catch (error) {
        console.error('Task error:', error);
    }
}

async function loadReferralStats() {
    const telegramId = tg.initDataUnsafe?.user?.id;
    
    try {
        const response = await apiFetch(`/referrals/${telegramId}`);
        const data = await response.json();
        const referralCountEl = document.getElementById('referralCount');
        if (referralCountEl) {
            referralCountEl.textContent = data.count;
        }
    } catch (error) {
        console.error('Referral error:', error);
    }
}

function updateReferralLinkDisplay(telegramId) {
    const referralLink = `https://t.me/${BOT_USERNAME}/app?ref=${telegramId}`;
    const linkInput = document.getElementById('referralLink');
    if (linkInput) {
        linkInput.value = referralLink;
    }
}

function copyReferralLink(telegramId) {
    const referralLink = `https://t.me/${BOT_USERNAME}/app?ref=${telegramId}`;
    
    navigator.clipboard.writeText(referralLink).then(() => {
        showToast('✅ Referral link copied! Share with friends!');
    }).catch(() => {
        showToast('❌ Failed to copy. Copy manually below.');
    });
    
    const linkInput = document.getElementById('referralLink');
    if (linkInput) {
        linkInput.value = referralLink;
    }
}

async function withdraw(telegramId) {
    const amount = parseInt(document.getElementById('withdrawAmount').value);
    
    if (!amount || amount < 5000) {
        showToast('Minimum withdrawal is 5000 coins');
        return;
    }
    
    try {
        const response = await apiFetch(`/withdraw/${telegramId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount })
        });
        
        if (response.ok) {
            const result = await response.json();
            showToast(result.message || 'Withdrawal request submitted!');
            document.getElementById('withdrawAmount').value = '';
            await loadUserData(telegramId, null);
        } else {
            const error = await response.json();
            showToast(error.error);
        }
    } catch (error) {
        console.error('Withdraw error:', error);
        showToast('Network error');
    }
}

// ========== PURCHASE / SHOP FUNCTIONS ==========

function setupPurchaseButtons() {
    // Small pack
    const smallBtn = document.getElementById('buySmall');
    if (smallBtn) {
        smallBtn.addEventListener('click', () => purchaseCoins('small'));
    }
    
    // Medium pack
    const mediumBtn = document.getElementById('buyMedium');
    if (mediumBtn) {
        mediumBtn.addEventListener('click', () => purchaseCoins('medium'));
    }
    
    // Large pack
    const largeBtn = document.getElementById('buyLarge');
    if (largeBtn) {
        largeBtn.addEventListener('click', () => purchaseCoins('large'));
    }
}

async function purchaseCoins(packId) {
    const telegramId = tg.initDataUnsafe?.user?.id;
    
    if (!telegramId) {
        showToast('User not found. Please restart the app.');
        return;
    }
    
    const pack = COIN_PACKS[packId];
    if (!pack) {
        showToast('Invalid pack selected.');
        return;
    }
    
    showToast('Creating invoice...');
    
    try {
        const response = await apiFetch(`/create-invoice`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                telegramId: telegramId,
                starsAmount: pack.stars,
                coinAmount: pack.coins
            })
        });
        
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to create invoice');
        }
        
        const data = await response.json();
        const invoiceLink = data.invoiceLink;
        
        // Open Telegram Stars payment window
        tg.openInvoice(invoiceLink, (status) => {
            if (status === 'paid') {
                showToast(`✅ Purchase successful! +${pack.coins} coins added!`);
                // Refresh balance
                loadUserData(telegramId, null);
                tg.HapticFeedback.notificationOccurred('success');
            } else if (status === 'failed') {
                showToast('❌ Payment failed. Please try again.');
            } else if (status === 'cancelled') {
                showToast('Payment was cancelled.');
            }
        });
        
    } catch (error) {
        console.error('Purchase error:', error);
        showToast(`Error: ${error.message}`);
    }
}

function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    
    toast.textContent = message;
    toast.classList.add('show');
    setTimeout(() => {
        toast.classList.remove('show');
    }, 2000);
}

// Start the app
init();