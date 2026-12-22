# Change log

## 4.0.0

Use `hmpps-rest-client` 3.x for authentication and verification, including its new redirect and
response handling. Type the token store against the commands it uses so Redis 5 and 6 clients
can both adopt the transport without changing their protocol settings.

## 3.1.0

Move to node 26

## 3.0.0

Updates redis node library to version 6, which changes type definitions of the client class.
Defaults to the `RESP3` protocol which servers 6+ support.

## 2.0.0

Drops support for node engine 20 (no longer maintained) and adds 26 (will be LTS later this year).

## 1.0.1

RedisTokenStore defaults Redis key prefix as `systemToken:`, optional constructor arg to override this to allow setting
a custom prefix.

## 1.0.0

Move to node 24

  @ministryofjustice/hmpps-rest-client  ^0.0.2   →   ^1.0.0
  @types/express                        ^14.0.5  →  ^14.0.10
  redis                                 ^5.8.2   →   ^5.9.0

## 0.0.3

  nock    ^14.0.5   →   ^14.0.10
  redis   ^5.5.6   →     ^5.8.2

## 0.0.1

Initial release

  @ministryofjustice/hmpps-rest-client  ^0.0.1-alpha.4  →  ^0.0.1-alpha.11
  @types/express                              ^4.17.21  →           ^5.0.3
  nock                                         ^13.5.6  →          ^14.0.5
  redis                                         ^4.7.0  →           ^5.5.6
