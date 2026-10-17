# DRINK2 notifications

Open your profile, tap the settings gear, and find **Notifications**. There are five category switches, including important activity, a master push switch, and a sound switch. Save settings to apply them across your registered devices.

| Notification | Recipient | Tap action |
| --- | --- | --- |
| Event invitations | An account added to an event by its host, or invited to bartend | Opens that event; pending bartender invitations open the acceptance dialog on Home |
| Your drink delivered / ready for collection | The person whose order was marked delivered, or whose pickup was marked ready | Opens the event's Orders view and that completed ticket |
| Someone ordered a drink | Hosts and bartenders, including teammates other than the assigned bartender; excludes the person placing/logging the order | Opens the event's Orders view |
| Event ended | Current attendees and the owner, excluding the person who ended it | Opens the event recap |
| Important activity | Relevant attendees or bar staff for event updates, cancellations, access decisions and order cancellations | Opens the relevant event or access view |

An anonymous QR link has no known recipient until someone opens it. Creating/copying a QR link does not send a push to an unidentified person. Joining your own link, accepting an invitation, and approved re-entry do not generate a second invitation. Named attendees without an account have no push destination.

Friend requests remain in the app. Important access decisions and re-entry activity use the important-activity category, alongside event updates/cancellations and order cancellation. Removed attendees do not receive an event-ended alert. Alerts go to the people affected by the activity; new-order alerts go to the bar team.

Home shows a single priority list with a maximum of **five rows total**: incoming friend requests, pending bartender invitations, unread direct event invitations and important event-access notices. The actual row count shrinks to fit the space left after the greeting, current event and main actions; Home has no scrolling list or inline expansion. Friend requests and pending bartender invitations have accept/decline controls. Ordinary drink, order and event-update history stays out of this Home list. The durable activity store still records those events, and push delivery remains governed by the category preferences above. Bartender push notices are excluded from the activity query on Home because the pending invitation already provides the actionable row; responding does not leave a duplicate invitation notice behind.

Preferences are saved in Supabase and cached per account. Both enqueueing and dispatch check the master/category opt-outs. Existing invitation opt-outs are retained through the `bartender_invites` storage field, which now covers all event invitations; `event_ended` is a separate new field. Delivery and pickup share the existing `drink-ready` transport kind and category switch. Pickup displays **Ready for collection**, while other orders display the delivered wording. See [pickup behavior and release status](EVENT_STATS_AND_PICKUP.md).

The private durable worker sends batches of at most 100 messages, checks Expo receipts, retries transient failures and retires invalid devices. Before sending, it rechecks membership, bar-team role and ticket state. Removed attendees do not receive queued event alerts; former bartenders do not receive queued new-order alerts; already-delivered/cancelled tickets do not send stale new-order alerts. It suppresses invitations that are no longer pending or whose event ended before transport. Repeated delivery/end calls do not create duplicate alerts. Notification responses are deduplicated during startup and routed only to known app screens.

The notification migrations are applied to the production Supabase project. Tests passed for the four triggers, recipient rules, opt-outs, invitation acceptance, repeated event ending, recap routing, send-time membership/role checks, transport batching and authenticated access controls. The 401-person/600-order lifecycle simulation also passed. All database fixtures and fake network requests rolled back; no real notification was sent by these tests.

Physical delivery remains unverified. Firebase and EAS FCM V1 credentials are configured. Device registrations can change and are not proof of successful delivery. Install a compatible native build, allow notifications and complete [the physical-device checks](ANDROID_DEVICE_CHECKS.md) before claiming alerts work on a phone.

The existing [Supabase anonymous-access advisor](https://supabase.com/docs/guides/database/database-advisors?queryGroups=lint&lint=0012_auth_allow_anonymous_sign_ins) notices include account-scoped notification preferences/tokens because anonymous guests need those features. This migration does not broaden their policies. Private notification functions retain an empty search path and deny direct execution by anonymous/authenticated clients. Existing project-wide advisor findings remain outside this notification change.
