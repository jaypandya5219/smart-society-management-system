# Diagram 6 — Class Diagram

**Purpose:** Model the main domain entities, their key attributes and associations, plus the application-service classes that implement authentication, AI, notifications and auditing. The physical schema is shown separately in the ER diagram.

```mermaid
classDiagram
    direction TB

    class Society {
        +int id
        +string name
        +string code
        +string address
        +string city
        +int total_flats
        +string blocks
        +string rules
    }

    class User {
        +int id
        +int society_id
        +string name
        +string email
        +string phone
        +string password_hash
        +string role
        +int flat_id
        +string avatar
        +boolean is_active
        +json notification_prefs
    }

    class Flat {
        +int id
        +int society_id
        +string block
        +string flat_number
        +int floor
        +string type
        +int area
        +string status
        +int owner_id
        +int tenant_id
        +real maintenance_amount
    }

    class Visitor {
        +int id
        +int society_id
        +int flat_id
        +string name
        +string phone
        +string purpose
        +string category
        +string pass_code
        +string approval_status
        +string status
        +int risk_score
        +string risk_level
        +json risk_reasons
        +string image_hash
        +datetime scheduled_from
        +datetime scheduled_to
        +datetime entry_time
        +datetime exit_time
    }

    class Blacklist {
        +int id
        +int society_id
        +string name
        +string phone
        +string reason
        +int added_by
    }

    class MaintenanceBill {
        +int id
        +int society_id
        +int flat_id
        +string period
        +real amount
        +real utilities
        +real late_fee
        +real total
        +string status
        +date due_date
        +datetime paid_at
        +string payment_method
        +string txn_id
        +string receipt_no
    }

    class Expense {
        +int id
        +int society_id
        +string category
        +string title
        +real amount
        +date expense_date
        +string vendor
        +int created_by
    }

    class Complaint {
        +int id
        +int society_id
        +int flat_id
        +int user_id
        +string ticket_no
        +string category
        +string title
        +string description
        +string priority
        +string status
        +string assigned_to
        +string photo
        +int rating
        +string feedback
        +int sla_hours
        +datetime due_at
        +datetime resolved_at
    }

    class Notice {
        +int id
        +int society_id
        +string title
        +string content
        +string category
        +boolean is_pinned
        +string attachment
        +int posted_by
        +datetime expires_at
    }

    class NoticeRead {
        +int notice_id
        +int user_id
        +datetime read_at
    }

    class Amenity {
        +int id
        +int society_id
        +string name
        +string icon
        +int capacity
        +string opening_time
        +string closing_time
        +real price
        +boolean is_active
    }

    class Booking {
        +int id
        +int society_id
        +int amenity_id
        +int user_id
        +date booking_date
        +string start_time
        +string end_time
        +int guests
        +real amount
        +string status
        +string payment_status
    }

    class Poll {
        +int id
        +int society_id
        +string question
        +string description
        +json options
        +boolean is_anonymous
        +datetime starts_at
        +datetime ends_at
        +string status
        +int created_by
    }

    class PollVote {
        +int id
        +int poll_id
        +int user_id
        +int option_index
    }

    class Vehicle {
        +int id
        +int society_id
        +int flat_id
        +int user_id
        +string vehicle_number
        +string type
        +string model
        +string color
        +string parking_slot
    }

    class ParkingSlot {
        +int id
        +int society_id
        +string slot_number
        +string type
        +string status
        +int flat_id
        +int visitor_id
    }

    class ParkingBooking {
        +int id
        +int society_id
        +int slot_id
        +int user_id
        +string guest_name
        +string vehicle_number
        +datetime from_time
        +datetime to_time
        +string status
    }

    class Violation {
        +int id
        +int society_id
        +int reported_by
        +string vehicle_number
        +string description
        +string location
        +string status
    }

    class CommunityPost {
        +int id
        +int society_id
        +int user_id
        +string title
        +string content
        +string category
        +real price
        +string item_type
        +string image
        +json likes
        +string status
    }

    class Comment {
        +int id
        +int post_id
        +int user_id
        +string content
    }

    class Event {
        +int id
        +int society_id
        +string title
        +string description
        +date event_date
        +string start_time
        +string end_time
        +string venue
        +int created_by
    }

    class EventRsvp {
        +int event_id
        +int user_id
    }

    class EmergencyContact {
        +int id
        +int society_id
        +string name
        +string role
        +string phone
        +string category
    }

    class SosAlert {
        +int id
        +int society_id
        +int user_id
        +int flat_id
        +string message
        +string location
        +string status
        +int acknowledged_by
        +datetime resolved_at
    }

    class PatrolLog {
        +int id
        +int society_id
        +int guard_id
        +string checkpoint
        +string status
        +string notes
    }

    class Notification {
        +int id
        +int user_id
        +int society_id
        +string title
        +string message
        +string type
        +string priority
        +string link
        +boolean is_read
    }

    class AuditLog {
        +int id
        +int society_id
        +int user_id
        +string action
        +string entity
        +int entity_id
        +string details
    }

    class Otp {
        +int id
        +string target
        +string code_hash
        +string purpose
        +datetime expires_at
        +boolean used
    }

    class AuthService {
        +login(email, password)
        +register(details)
        +signToken(user)
        +verifyToken(token)
        +requireRole(roles)
        +publicUser(user)
    }

    class AIEngine {
        +assessRisk(context)
        +adminInsights(societyId)
        +forecastAmenity(amenityId)
        +chat(user, message)
        +frequentVisitors(societyId)
        +faceMatch(hash)
    }

    class NotificationService {
        +notify(userIds, payload)
        +notifySociety(societyId, payload)
        +notifyRoles(societyId, roles, payload)
        +emitUser(userId, event, payload)
        +emitSociety(societyId, event, payload)
    }

    class AuditService {
        +audit(req, action, entity, entityId, details)
    }

    %% Core associations
    Society "1" --> "0..*" User : has
    Society "1" --> "0..*" Flat : contains
    Flat "1" --> "0..*" User : accommodates
    User "0..1" --> "0..*" Flat : owns
    User "0..1" --> "0..*" Flat : rents

    Society "1" --> "0..*" Visitor : hosts
    Flat "1" --> "0..*" Visitor : receives
    User "1" --> "0..*" Visitor : creates
    Society "1" --> "0..*" Blacklist : maintains
    User "1" --> "0..*" Blacklist : adds

    Society "1" --> "0..*" MaintenanceBill : issues
    Flat "1" --> "0..*" MaintenanceBill : billed_for
    Society "1" --> "0..*" Expense : records
    User "1" --> "0..*" Expense : enters

    Society "1" --> "0..*" Complaint : receives
    Flat "1" --> "0..*" Complaint : concerns
    User "1" --> "0..*" Complaint : raises

    Society "1" --> "0..*" Notice : publishes
    User "1" --> "0..*" Notice : posts
    Notice "1" --> "0..*" NoticeRead : tracks
    User "1" --> "0..*" NoticeRead : reads

    Society "1" --> "0..*" Amenity : provides
    Amenity "1" --> "0..*" Booking : has
    User "1" --> "0..*" Booking : makes

    Society "1" --> "0..*" Poll : runs
    User "1" --> "0..*" Poll : creates
    Poll "1" --> "0..*" PollVote : collects
    User "1" --> "0..*" PollVote : casts

    Society "1" --> "0..*" Vehicle : registers
    Flat "1" --> "0..*" Vehicle : parks
    User "1" --> "0..*" Vehicle : owns
    Society "1" --> "0..*" ParkingSlot : has
    Flat "1" --> "0..*" ParkingSlot : allocated
    ParkingSlot "1" --> "0..*" ParkingBooking : booked
    User "1" --> "0..*" ParkingBooking : reserves
    Society "1" --> "0..*" Violation : records
    User "1" --> "0..*" Violation : reports

    Society "1" --> "0..*" CommunityPost : contains
    User "1" --> "0..*" CommunityPost : authors
    CommunityPost "1" --> "0..*" Comment : has
    User "1" --> "0..*" Comment : writes
    Society "1" --> "0..*" Event : hosts
    User "1" --> "0..*" Event : creates
    Event "1" --> "0..*" EventRsvp : receives
    User "1" --> "0..*" EventRsvp : attends

    Society "1" --> "0..*" EmergencyContact : lists
    Society "1" --> "0..*" SosAlert : receives
    User "1" --> "0..*" SosAlert : raises
    User "1" --> "0..*" SosAlert : acknowledges
    Society "1" --> "0..*" PatrolLog : records
    User "1" --> "0..*" PatrolLog : patrols

    User "1" --> "0..*" Notification : receives
    Society "1" --> "0..*" Notification : scopes
    Society "1" --> "0..*" AuditLog : scopes
    User "1" --> "0..*" AuditLog : performs

    %% Service dependencies
    AuthService ..> User : authenticates
    AuthService ..> Otp : verifies
    AIEngine ..> Visitor : scores
    AIEngine ..> Booking : forecasts
    AIEngine ..> Complaint : summarises
    NotificationService ..> Notification : creates
    AuditService ..> AuditLog : writes
```

**Key points**

- The domain model follows the SQLite schema. Entities are persisted as rows; nested values such as `risk_reasons`, poll `options`, post `likes` and `notification_prefs` are JSON strings decoded at the API boundary.
- `owner_id`/`tenant_id` on `Flat` are denormalised convenience links; `User.flat_id` is the primary assignment used for access control and filtering.
- Services are stateless modules in the Express process. `AIEngine` is deterministic and local, `NotificationService` writes notifications and emits Socket.io events, and `AuditService` records sensitive actions.
- Passwords are stored as bcrypt hashes and never exposed by `publicUser`; the `User.password_hash` attribute is intentionally not returned to the client.
- `Otp` stores a digest/hash in the hardened implementation, not a reusable plaintext code.
