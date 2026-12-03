import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCrspqvkv8w9S-vWgH1E0s833GTS8YSk7g",
  authDomain: "sms-phase-1-testing.firebaseapp.com",
  projectId: "sms-phase-1-testing",
  storageBucket: "sms-phase-1-testing.firebasestorage.app",
  messagingSenderId: "1075765101591",
  appId: "1:1075765101591:web:1f8ee50f76fcd14b6f0852"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

export default app;
