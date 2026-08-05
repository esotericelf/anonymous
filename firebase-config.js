// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDNErAw5eFD1bHGLdRf7vpAGPOuItMzuXA",
  authDomain: "anonymous-48bbe.firebaseapp.com",
  projectId: "anonymous-48bbe",
  storageBucket: "anonymous-48bbe.firebasestorage.app",
  messagingSenderId: "1096825998800",
  appId: "1:1096825998800:web:5ce9a2a04acdc28f58fdd5",
  measurementId: "G-RC81BYWHJG"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);