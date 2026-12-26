# KEA SMS 13.3 parent portal and student ID cards

This release targets the existing KEA Firebase project `smythworld-sm-system` and the `keacademy` Netlify site. The source is intended for the `kea-parent-portal-id-cards` branch.

## Production setup

1. Verify the Firebase project ID before any changes. In the existing project, confirm that Email/Password sign-in is enabled and that the current administrator's UID has an active `school_admins` document.
2. Save a copy of the current published Firestore rules. Compare them with `firestore.rules` in this branch. The change from the KEA branch baseline adds the `linkedParent` helper and two collection matches. Preserve any newer live rules for existing collections. Publish the reviewed rules in the Firebase Console before allowing parent accounts to sign in. The Netlify upload does not apply rules.
3. Publish the built Netlify ZIP to the existing KEA site. Verify that an existing admin and teacher can still sign in. Test the parent workflow with a controlled account and authorized sample records before inviting families.

## Parent Portal

Open **Parents → Add parent**. Verify the guardian and child links. Enter an email and either a temporary password for a new account or the verified UID of an existing account in this Firebase project. Link one or more children, choose **Save parent**, then **Publish updates**. To revoke access, edit the profile, uncheck **Enable parent access**, and save. Remove individual child links in the same form.

Parents use the same sign-in screen. They can switch between linked children and read published attendance, fees, school updates, homework and timetable. Publishing takes a snapshot. Publish again when school records change. Parent accounts and published views are included in the existing cloud backup workflow.

## Student ID cards

Open **Students → Print ID**. The card uses the student's existing KEA system ID. To add a blood group, edit the student and save a verified value. The optional photo is held only for the print preview. Choose **Print / Save as PDF** with A4 and 100% scale for the portrait card. Review the school registration, DISE number, and address in the preview before printing.
