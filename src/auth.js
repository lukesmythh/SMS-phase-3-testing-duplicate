
import { auth } from './firebase.js'
import {
  signInWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from 'firebase/auth'

// Administrator login
export function loginUser(email, password) {
  return signInWithEmailAndPassword(
    auth,
    email,
    password
  )
}

// Check whether a user is logged in
export function watchLogin(callback) {
  return onAuthStateChanged(auth, callback)
}

// Log out
export function logoutUser() {
  return signOut(auth)
}
