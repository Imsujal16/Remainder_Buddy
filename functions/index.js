const functions = require("firebase-functions");
const admin = require("firebase-admin");

admin.initializeApp();

exports.timetableNotifier = functions
  .runWith({ timeoutSeconds: 55, maxInstances: 1 })
  .pubsub.schedule("* * * * *")
  .timeZone("Asia/Kolkata")
  .onRun(async (context) => {
    // 1. Native API se current IST time nikalo
    const now = new Date();
    const options = { timeZone: "Asia/Kolkata", hour12: false };
    const formatter = new Intl.DateTimeFormat('en-US', {
        ...options,
        hour: 'numeric',
        minute: 'numeric',
        weekday: 'short'
    });
    
    const parts = formatter.formatToParts(now);
    let currentHour = 0, currentMinute = 0, currentDay = '';

    parts.forEach(part => {
        if (part.type === 'hour') currentHour = parseInt(part.value, 10);
        if (part.type === 'minute') currentMinute = parseInt(part.value, 10);
        if (part.type === 'weekday') currentDay = part.value; 
    });

    // 2. Sirf din ke time run karo (07:00 to 18:59)
    if (currentHour < 7 || currentHour >= 19) {
        console.log("Classes off. Sleeping to save reads.");
        return null;
    }

    // 3. 5 Minute aage ka time calculate karo (Yahan 5 minute set kiya hai)
    let targetMinute = currentMinute + 5;
    let targetHour = currentHour;
    if (targetMinute >= 60) {
        targetMinute -= 60;
        targetHour += 1;
    }
    
    const targetTimeStr = `${String(targetHour).padStart(2, '0')}:${String(targetMinute).padStart(2, '0')}`;
    
    const db = admin.firestore();
    const messaging = admin.messaging();
    
    // 4. Sabhi users ka data fetch karo
    const schedulesSnap = await db.collection("schedules").get();
    const notifications = [];
    const staleTokens = [];

    schedulesSnap.forEach((doc) => {
        const token = doc.id;
        const timetable = doc.data().timetable || [];

        // 5. Timetable mein match dhundo
        timetable.forEach((reminder) => {
            if (reminder.day === currentDay && reminder.time === targetTimeStr) {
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
                    // Agar user ne app delete kar di hai, toh token mark karo
                    if (error.code === 'messaging/invalid-registration-token' || error.code === 'messaging/registration-token-not-registered') {
                        staleTokens.push(token);
                    }
                });
                notifications.push(sendPromise);
            }
        });
    });

    // 6. Ek sath saare messages fire karo
    if (notifications.length > 0) {
        await Promise.allSettled(notifications);
    }

    // 7. Dead tokens ko database se delete karo
    if (staleTokens.length > 0) {
        const batch = db.batch();
        staleTokens.forEach(token => {
            batch.delete(db.collection("schedules").doc(token));
        });
        await batch.commit();
    }

    return null;
  });