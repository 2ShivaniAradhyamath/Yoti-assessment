// test-yoti.js
require('dotenv').config();
const axios = require('axios');

const YOTI_BASE = process.env.YOTI_API_BASE || 'https://api.yoti.com/sandbox/v1';
const YOTI_KEY = process.env.YOTI_API_KEY;
const SDK_ID = process.env.YOTI_SDK_ID;
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

async function testYoti() {
  const payload = {
    sdk_id: SDK_ID,
    user_tracking_id: "test-user-123",
    callback_url: `${BASE_URL}/api/yoti/callback`,
    resources: ["AGE_ESTIMATION", "LIVENESS"],
    requested_checks: [
      { type: "age_over", config: { age: 18 } }
    ]
  };

  console.log("📤 Sending payload:", JSON.stringify(payload, null, 2));

  try {
    const response = await axios.post(`${YOTI_BASE}/sessions`, payload, {
      headers: {
        Authorization: `Bearer ${YOTI_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 10000
    });

    console.log("✅ Success! Response data:");
    console.log(JSON.stringify(response.data, null, 2));

  } catch (err) {
    console.error("❌ Error calling Yoti:");
    console.error("Status:", err.response?.status);
    console.error("Data:", err.response?.data);
    console.error("Message:", err.message);
  }
}

testYoti();
