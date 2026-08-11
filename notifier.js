const admin          = require('firebase-admin');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore }        = require('firebase-admin/firestore');
const { getMessaging }        = require('firebase-admin/messaging');
const cron           = require('node-cron');
const serviceAccount = require('./serviceAccountKey.json');

// firebase-admin v11+ uses modular sub-package imports
initializeApp({
  credential: cert(serviceAccount),
});

const db        = getFirestore();
const messaging = getMessaging();

console.log("🕷️ THWIP Engine Started! Waiting for the right time...");

cron.schedule('* * * * *', async () => {
    const now = new Date();
    const options = { timeZone: "Asia/Kolkata", hour12: false };
    const formatter = new Intl.DateTimeFormat('en-US', {
        ...options, hour: 'numeric', minute: 'numeric', weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    let currentHour = 0, currentMinute = 0, currentDay = '';

    parts.forEach(part => {
        if (part.type === 'hour') currentHour = parseInt(part.value, 10);
        if (part.type === 'minute') currentMinute = parseInt(part.value, 10);
        if (part.type === 'weekday') currentDay = part.value; 
    });

    if (currentHour < 7 || currentHour >= 19) return;

    let targetMinute = currentMinute + 5;
    let targetHour = currentHour;
    if (targetMinute >= 60) {
        targetMinute -= 60;
        targetHour += 1;
    }
    
    const targetTimeStr = `${String(targetHour).padStart(2, '0')}:${String(targetMinute).padStart(2, '0')}`;
    
    const schedulesSnap = await db.collection("schedules").get();
    const notifications = [];
    const staleTokens = [];

    schedulesSnap.forEach((doc) => {
        const token = doc.id;
        const timetable = doc.data().timetable || [];

        timetable.forEach((reminder) => {
            if (reminder.day === currentDay && reminder.time === targetTimeStr) {
                console.log(`[THWIP] Sending notification for ${reminder.subject || 'Class'}...`);
                const message = {
                    token: token,
                    webpush: {
                        notification: {
                            title: "THWIP! 🕷️",
                            body: `${reminder.subject || reminder.rawCell} · Room ${reminder.room || 'TBD'}`,
                            icon: "/app-icon.jpg",
                            requireInteraction: true,
                            actions: [
                                { action: "open", title: "Open App" },
                                { action: "dismiss", title: "Later" }
                            ]
                        }
                    }
                };

                const sendPromise = messaging.send(message).catch((error) => {
                    if (error.code === 'messaging/invalid-registration-token' || error.code === 'messaging/registration-token-not-registered') {
                        staleTokens.push(token);
                    }
                });
                notifications.push(sendPromise);
            }
        });
    });

    if (notifications.length > 0) {
        await Promise.allSettled(notifications);
        console.log(`✅ Sent ${notifications.length} notification(s).`);
    }

    if (staleTokens.length > 0) {
        const batch = db.batch();
        staleTokens.forEach(token => batch.delete(db.collection("schedules").doc(token)));
        await batch.commit();
        console.log(`🗑️ Deleted ${staleTokens.length} dead tokens.`);
    }
});