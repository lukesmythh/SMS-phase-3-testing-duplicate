import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyD_hY41jhEYGXxiSzaUHZR3gb3NausECGM",
  authDomain: "smythworld-sm-system.firebaseapp.com",
  projectId: "smythworld-sm-system",
  storageBucket: "smythworld-sm-system.firebasestorage.app",
  messagingSenderId: "219849788566",
  appId: "1:219849788566:web:87fafc460dcf05431b06b7",
  measurementId: "G-9S34MTPLM5"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

export default app;
