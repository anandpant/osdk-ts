/*
 * Copyright 2025 Palantir Technologies, Inc. All rights reserved.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import type {
  DerivedPropertyLinkTypeSide,
  MarkingType,
  ObjectTypeFieldApiName,
} from "@osdk/client.unstable";

import type { LinkType } from "../links/LinkType.js";
import type { ObjectPropertyType } from "./ObjectPropertyType.js";
import type { ObjectType } from "./ObjectType.js";
import type { SecurityConditionDefinition } from "./SecurityCondition.js";

export type ObjectTypeDatasourceDefinition =
  | ObjectTypeDatasourceDefinition_stream
  | ObjectTypeDatasourceDefinition_dataset
  | ObjectTypeDatasourceDefinition_supplementalDataset
  | ObjectTypeDatasourceDefinition_restrictedView
  | ObjectTypeDatasourceDefinition_derived
  | ObjectTypeDatasourceDefinition_direct
  | ObjectTypeDatasourceDefinition_editsOnly;

export type ObjectTypeBaseDatasourceDefinition = Exclude<
  ObjectTypeDatasourceDefinition,
  | ObjectTypeDatasourceDefinition_derived
  | ObjectTypeDatasourceDefinition_supplementalDataset
>;

export type ObjectTypePsgDatasourceDefinition = Extract<
  ObjectTypeBaseDatasourceDefinition,
  {
    objectSecurityPolicy?: ObjectSecurityPolicy;
    propertySecurityGroups?: Array<PropertySecurityGroup>;
  }
>;

export function isBaseDatasource(
  datasource: ObjectTypeDatasourceDefinition,
): datasource is ObjectTypeBaseDatasourceDefinition {
  return (
    datasource.type !== "derived" && datasource.type !== "supplementalDataset"
  );
}

export function filterDatasourcesByType<
  T extends ObjectTypeDatasourceDefinition["type"],
>(
  datasources: ReadonlyArray<ObjectTypeDatasourceDefinition>,
  type: T,
): Array<Extract<ObjectTypeDatasourceDefinition, { type: T }>> {
  return datasources.filter(
    (ds): ds is Extract<ObjectTypeDatasourceDefinition, { type: T }> =>
      ds.type === type,
  );
}

export function getDatasourceConflictResolution(
  datasource: ObjectTypeDatasourceDefinition,
): ObjectTypeDatasourceConflictResolution | undefined {
  switch (datasource.type) {
    case "dataset":
    case "restrictedView":
    case "direct":
      return datasource.conflictResolution;
    case "stream":
    case "editsOnly":
    case "derived":
    case "supplementalDataset":
      return undefined;
    default: {
      const _exhaustive: never = datasource;
      return _exhaustive;
    }
  }
}

export function getDatasourceSecurityConfig(
  datasource: ObjectTypeDatasourceDefinition,
):
  | {
      objectSecurityPolicy: ObjectSecurityPolicy | undefined;
      propertySecurityGroups: Array<PropertySecurityGroup> | undefined;
    }
  | undefined {
  switch (datasource.type) {
    case "dataset":
    case "direct":
    case "editsOnly":
      return {
        objectSecurityPolicy: datasource.objectSecurityPolicy,
        propertySecurityGroups: datasource.propertySecurityGroups,
      };
    case "stream":
    case "restrictedView":
    case "derived":
    case "supplementalDataset":
      return undefined;
    default: {
      const _exhaustive: never = datasource;
      return _exhaustive;
    }
  }
}

export function resolveBaseDatasource(
  datasources?: ReadonlyArray<ObjectTypeDatasourceDefinition>,
): ObjectTypeBaseDatasourceDefinition {
  return (
    datasources?.find(isBaseDatasource) ??
      // For historical reasons we fallback to a dataset if no
      // datasource is provided
      { type: "dataset" }
  );
}

export interface SupplementalDatasetProperties {
  /** Object-scoped name used for both the dataset locator and the datasource. */
  datasourceName: string;
  /** The primary key followed by the properties listed on the dataset. */
  properties: ObjectPropertyType[];
}

/**
 * Splits dataset-backed properties between the base dataset and any
 * supplemental datasets. Every split includes the primary key.
 */
export function splitDatasetProperties(
  objectType: ObjectType,
  properties: ReadonlyArray<ObjectPropertyType>,
): {
  base: ObjectPropertyType[];
  supplemental: SupplementalDatasetProperties[];
} {
  const supplementalDatasets = filterDatasourcesByType(
    objectType.datasources ?? [],
    "supplementalDataset",
  );
  if (supplementalDatasets.length === 0) {
    return { base: [...properties], supplemental: [] };
  }
  const byApiName = new Map(properties.map((prop) => [prop.apiName, prop]));
  const primaryKey = byApiName.get(objectType.primaryKeyPropertyApiName);
  if (!primaryKey) {
    throw new Error(
      `Object "${objectType.apiName}" must back its primary key with a dataset to use supplemental datasets.`,
    );
  }
  const claimed = new Set<string>();
  const supplemental = supplementalDatasets.map((dataset) => ({
    datasourceName: `${objectType.apiName}.${dataset.name}`,
    properties: [
      primaryKey,
      ...dataset.properties.map((apiName) => {
        const prop = byApiName.get(apiName);
        if (!prop || apiName === objectType.primaryKeyPropertyApiName) {
          throw new Error(
            `Object "${objectType.apiName}" supplemental dataset "${dataset.name}" cannot map property "${apiName}".`,
          );
        }
        claimed.add(apiName);
        return prop;
      }),
    ],
  }));
  return {
    base: properties.filter((prop) => !claimed.has(prop.apiName)),
    supplemental,
  };
}

export interface ObjectTypeDatasourceDefinition_dataset {
  type: "dataset";
  conflictResolution?: ObjectTypeDatasourceConflictResolution;
  markingConstraints?: ObjectTypeDatasourceMarkingConstraints;
  objectSecurityPolicy?: ObjectSecurityPolicy;
  propertySecurityGroups?: Array<PropertySecurityGroup>;
}

/**
 * An additional dataset that supplies some columns of a read-only object type
 * whose base datasource is a `dataset`. Each row joins the base dataset row
 * with the same primary key; rows are never unioned.
 *
 * The primary key is mapped from every dataset, so each dataset must contain
 * the primary key column. Security policies, marking properties, and edits are
 * not supported on object types that use supplemental datasets.
 */
export interface ObjectTypeDatasourceDefinition_supplementalDataset {
  type: "supplementalDataset";
  /**
   * Stable name for this dataset, unique within the object type. It identifies
   * the Marketplace dataset input and datasource, so renaming it changes both.
   * Must start with a letter and contain only letters, digits, and `_`.
   */
  name: string;
  /**
   * Non-primary-key properties read from this dataset. Every other non-derived
   * property is read from the base dataset.
   */
  properties: Array<ObjectTypeFieldApiName>;
}

export type ObjectTypeDatasourceConflictResolution =
  | { type: "userEdits" }
  | {
      type: "mostRecentValue";
      timestampPropertyApiName: ObjectTypeFieldApiName;
    };

/**
 * Settings for the marking-value constraints on a datasource, not read-access
 * policies. Allowed markings, organizations, and maximum classification are
 * supplied through Marketplace marking inputs, not configured here.
 */
export type ObjectTypeDatasourceMarkingConstraints = {
  /**
   * Settings for the shared constraint on ordinary mandatory and organization
   * markings. Requires a `MANDATORY` marking property on the datasource.
   */
  mandatory?: ObjectTypeMarkingConstraintSettings;
  /**
   * Settings for the maximum-classification constraint. Requires a `CBAC`
   * marking property on the datasource.
   */
  cbac?: ObjectTypeMarkingConstraintSettings;
};

export type ObjectTypeMarkingConstraintSettings = {
  /**
   * Allows the datasource's allowed marking set to be empty. In that case,
   * corresponding marking properties may contain only empty arrays. This does
   * not bypass access controls or govern whether individual rows may have empty
   * marking arrays when the allowed set is nonempty.
   *
   * Defaults to false. Omitted from serialized output when undefined.
   */
  allowEmptyMarkings?: boolean;
};

export interface ObjectSecurityPolicy {
  name: string;
  granularPolicy?: SecurityConditionDefinition;
  appliedMarkings?: Record<string, MarkingType>;
  assumedMarkings?: Record<string, MarkingType>;
}

export interface PropertySecurityGroup {
  name: string;
  properties: Array<string>;
  granularPolicy?: SecurityConditionDefinition;
  appliedMarkings?: Record<string, MarkingType>;
  assumedMarkings?: Record<string, MarkingType>;
}

export interface ObjectTypeDatasourceDefinition_stream {
  type: "stream";
  markingConstraints?: ObjectTypeDatasourceMarkingConstraints;
  // Retention period must be in ISO 8601 duration format
  retentionPeriod?: string;
}

export interface ObjectTypeDatasourceDefinition_restrictedView {
  type: "restrictedView";
  conflictResolution?: ObjectTypeDatasourceConflictResolution;
  markingConstraints?: ObjectTypeDatasourceMarkingConstraints;
}

export interface ObjectTypeDatasourceDefinition_derived {
  type: "derived";
  linkDefinition: Array<DerivedPropertiesLinkDefinition>;
  // property->property is linkedProperties, property->aggregation is aggregatedProperties
  propertyMapping:
    | Record<ObjectTypeFieldApiName, ObjectTypeFieldApiName>
    | Record<ObjectTypeFieldApiName, DerivedPropertyAggregation>;
}
export interface DerivedPropertiesLinkDefinition {
  linkType: LinkType;
  side?: DerivedPropertyLinkTypeSide;
}

// if the property is null on the object, it is ignored in aggregations
export type DerivedPropertyAggregation =
  | { type: "count" } // total count of objects
  | { type: "avg"; property: ObjectTypeFieldApiName }
  | { type: "sum"; property: ObjectTypeFieldApiName }
  | { type: "min"; property: ObjectTypeFieldApiName }
  | { type: "max"; property: ObjectTypeFieldApiName }
  | { type: "approximateCardinality"; property: ObjectTypeFieldApiName }
  | { type: "exactCardinality"; property: ObjectTypeFieldApiName }
  | { type: "collectList"; property: ObjectTypeFieldApiName; limit: number } // max limit is 100
  | { type: "collectSet"; property: ObjectTypeFieldApiName; limit: number }; // max limit is 100

export interface ObjectTypeDatasourceDefinition_direct {
  type: "direct";
  conflictResolution?: ObjectTypeDatasourceConflictResolution;
  markingConstraints?: ObjectTypeDatasourceMarkingConstraints;
  objectSecurityPolicy?: ObjectSecurityPolicy;
  propertySecurityGroups?: Array<PropertySecurityGroup>;
}

/**
 * Edits-only datasource with no backing datasource. Property values come
 * entirely from edits, with access controlled by property security groups.
 * Requires permission: "publicProject". Object and property security policies
 * cannot include assumedMarkings.
 */
export interface ObjectTypeDatasourceDefinition_editsOnly {
  type: "editsOnly";
  markingConstraints?: ObjectTypeDatasourceMarkingConstraints;
  objectSecurityPolicy?: ObjectSecurityPolicy;
  propertySecurityGroups?: Array<PropertySecurityGroup>;
}
