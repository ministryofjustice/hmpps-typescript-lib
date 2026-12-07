# Change log

## 2.1.1

Updated peer dependency requirement to permit use with MoJ frontend v13.

## 2.1.0

Move to node 26

## 2.0.3

Updated peer dependency requirement to permit use with MoJ frontend v12.

## 2.0.2

Updated peer dependency requirement to permit use with MoJ frontend v11.

## 2.0.1

Updated peer dependency requirement to permit use with MoJ frontend v10.

## 2.0.0

Drops support for node engine 20 (no longer maintained) and adds 26 (will be LTS later this year).

## 1.0.0

Updated the GOV.UK frontend types file to allow the `ConfigurableComponent` config field to be a `NestedObject`.
Added an example/test for the MoJ `FilterToggleButton`.
Also pinned npm to 11.11.1 for unit tests in GitHub actions as the latest Node 22 had issues getting the latest npm.

## 1.0.0-alpha.2

Updating types for GOV.UK frontend 6.1.0 (scripts were unchanged).

## 1.0.0-alpha.1

Adding manually-created ambient modules defining the exported items of:
- GOV.UK frontend 5.14.0
- MoJ frontend 8.0.1
- Accessible Autocomplete 3.0.1
