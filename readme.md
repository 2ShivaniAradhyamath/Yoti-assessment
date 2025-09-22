GAMING YOTI ASSESSMENT

USAGE:
This project implements a secure registration flow for GamingYoti.Users sign up with a unique username, email, and password, then complete Age Verification (18+) with Yoti AVS and a Liveness check before accessing the platform.

SETUP:
1. Clone the repository
git clone https://github.com/2ShivaniAradhyamath/Yoti-assessment.git
cd gamingyoti 

2. Install dependencies
npm install

3. Create .env file in project root
Add your Yoti sandbox credentials:

YOTI_API_KEY=your_api_key_here
YOTI_SDK_ID=your_sdk_id_here
YOTI_API_BASE=https://api.yoti.com/sandbox/v1
BASE_URL=http://localhost:3000

4. Run the server
node server.js

5. Test the app

Open http://localhost:3000/index.html
Register with username, email, and password
Start verification → redirect to Yoti Sandbox
After completing, results are displayed.



.env is included in .gitignore to keep API keys secure.
